package supervisor

import (
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"time"

	"github.com/kolotiloff/agent-messenger/internal/buildinfo"
	"github.com/kolotiloff/agent-messenger/internal/core"
	"github.com/kolotiloff/agent-messenger/internal/platform"
)

// Updating this computer at another computer's request (T-078, D-100,
// T-155, D-133). The client answers a request at once: it refuses on a Mac
// (Sparkle updates it in its own app), when it does not know the program
// file the owner installed, or while another update is going on. Running
// tasks are never interrupted: while live work remains the request is
// queued, this computer takes no new tasks, and the helper starts as soon
// as none runs. Otherwise it answers "updating" and starts the update
// helper from the program file: the helper installs the newest signed
// update with the same updater the window uses and restarts the background
// client from the installed program. The helper writes its result to a
// file; whichever client runs then (the old one or the new one) sends it
// and removes the file. Nothing is retried on its own: a helper that never
// reported is answered as failed after updateMarkerAge. The helper never
// touches active-runs.json or a reservation.

const (
	// ProgramFile, in the client's data folder, names the program file the
	// owner installed. The window writes it at each start on Windows and
	// Linux: the background client runs from a copy of the program.
	ProgramFile = "program.json"
	// RemoteUpdateResult is the helper's final result.
	RemoteUpdateResult = "remote-update.json"
	// remoteUpdateMarker says an update helper was started and has not
	// reported yet; it holds the request.
	remoteUpdateMarker = "remote-update.running"
)

// updateMarkerAge is how long a helper may take before its request is
// answered as failed.
var updateMarkerAge = 30 * time.Minute

// updateOS is the system the client runs on; replaced in tests.
var updateOS = runtime.GOOS

// RemoteUpdate is one request to update this computer and, in the result
// file, its outcome.
type RemoteUpdate struct {
	Broker  string `json:"broker"`
	Peer    string `json:"peer"`
	ID      string `json:"id"`
	State   string `json:"state,omitempty"`
	Version string `json:"version,omitempty"`
	Text    string `json:"text,omitempty"`
}

// UpdateStarter starts the update helper from program, detached from the
// client, for one request.
type UpdateStarter func(program string, job RemoteUpdate) error

// Refusals of a request to update this computer.
const (
	updateRefusedMac         = "На Mac обновление ставится кнопкой в самой программе: откройте Kotel на этом компьютере и нажмите «Обновиться»."
	updateRefusedOS          = "Обновление по сети не поддерживается на этой системе."
	updateRefusedUnsupported = "Этот фоновый клиент не поддерживает обновление по сети: откройте окно программы на том компьютере и повторите."
	updateRefusedProgram     = "Откройте окно программы на том компьютере один раз и повторите."
	updateRefusedBusy        = "Обновление на том компьютере уже идёт; дождитесь его результата."
)

func updateRefusedTasks(n int, tasks []core.ActiveTask) string {
	text := fmt.Sprintf("На компьютере идут задачи (%d). Обновите, когда они закончатся.", n)
	if len(tasks) == 0 {
		return text
	}
	// The owner sees what holds the computer: a blocked or interrupted task
	// does not end by itself and is closed by hand (D-120).
	names := make([]string, 0, len(tasks))
	stuck := false
	for _, t := range tasks {
		title := []rune(t.Title)
		if len(title) > 60 {
			title = append(title[:59], '…')
		}
		names = append(names, "«"+string(title)+"» ("+activeStateName(t.State)+")")
		stuck = stuck || t.State == "blocked" || t.State == "interrupted"
	}
	text += " " + strings.Join(names, ", ")
	if n > len(tasks) {
		text += fmt.Sprintf(" и ещё %d", n-len(tasks))
	}
	text += "."
	if stuck {
		text += " Прерванные и заблокированные задачи сами не закончатся: закройте их в окне этого компьютера или попросите координатора."
	}
	return text
}

func activeStateName(state string) string {
	switch state {
	case "running":
		return "работает"
	case "waiting_coordinator":
		return "ждёт координатора"
	case "waiting_owner":
		return "ждёт ответа"
	case "blocked":
		return "заблокирована"
	case "interrupted":
		return "прервана"
	}
	return "запуск не закончен"
}

// ProgramPath returns the program file the window last recorded, or "" if
// it is unknown or no longer a regular file.
func ProgramPath(root string) string {
	raw, err := os.ReadFile(filepath.Join(root, ProgramFile))
	if err != nil || len(raw) > 64<<10 {
		return ""
	}
	var in struct {
		Path string `json:"path"`
	}
	if json.Unmarshal(raw, &in) != nil || in.Path == "" || !filepath.IsAbs(in.Path) {
		return ""
	}
	if fi, err := os.Stat(in.Path); err != nil || !fi.Mode().IsRegular() {
		return ""
	}
	return in.Path
}

// InstallPrefix returns the prefix of an installation made by
// `messenger install` (<prefix>/lib/agent-messenger/<version>/messenger),
// or "" for a plain program file.
func InstallPrefix(executable string) string {
	version := filepath.Dir(executable)
	library := filepath.Dir(version)
	lib := filepath.Dir(library)
	if filepath.Base(executable) != "messenger" || filepath.Base(library) != "agent-messenger" || filepath.Base(lib) != "lib" {
		return ""
	}
	return filepath.Dir(lib)
}

// CoordinatorProgram is the program file the coordinator's connection in
// Claude starts (T-117): the program the owner installed, which updates
// replace, never the client's copy of one version. An installation made by
// `messenger install` is started through its bin/messenger link, which each
// update moves to the new version.
func CoordinatorProgram(root string) (string, error) {
	if p := ProgramPath(root); p != "" {
		if runtime.GOOS == "darwin" {
			p = macCoordinatorProgram(root, p)
		}
		if prefix := InstallPrefix(p); prefix != "" {
			link := filepath.Join(prefix, "bin", "messenger")
			if fi, err := os.Stat(link); err == nil && fi.Mode().IsRegular() {
				named := filepath.Join(prefix, "bin", "kotel")
				// Only select the managed alias. Another command may already own that name.
				if target, err := os.Readlink(named); err == nil && target == "messenger" {
					return named, nil
				}
				return link, nil
			}
		}
		return p, nil
	}
	return os.Executable()
}

// A standalone Mac review copy can record itself when opened with the regular
// data directory. Project integrations should still use the installed app.
func macCoordinatorProgram(root, recorded string) string {
	home, err := os.UserHomeDir()
	if err != nil {
		return recorded
	}
	defaultRoot, err := platform.DefaultRoot()
	if err != nil || filepath.Clean(root) != filepath.Clean(defaultRoot) ||
		!strings.HasSuffix(filepath.ToSlash(recorded), "/Kotel.app/Contents/Resources/kotel") {
		return recorded
	}
	applications := []string{filepath.Join(home, "Applications"), "/Applications"}
	for _, dir := range applications {
		if recorded == filepath.Join(dir, "Kotel.app", "Contents", "Resources", "kotel") {
			return recorded
		}
	}
	for _, dir := range applications {
		installed := filepath.Join(dir, "Kotel.app", "Contents", "Resources", "kotel")
		if fi, err := os.Stat(installed); err == nil && fi.Mode().IsRegular() && fi.Mode().Perm()&0o111 != 0 {
			return installed
		}
	}
	return recorded
}

// WriteProgramPath records the program file the owner installed.
func WriteProgramPath(root, program string) error {
	if !filepath.IsAbs(program) {
		return errors.New("program path is not absolute")
	}
	raw, err := json.Marshal(struct {
		Path string `json:"path"`
	}{program})
	if err != nil {
		return err
	}
	return writePrivate(filepath.Join(root, ProgramFile), raw)
}

// FinishRemoteUpdate is the helper's last step: it records the result for
// the client to send and clears the marker of a running update.
func FinishRemoteUpdate(root string, result RemoteUpdate) error {
	raw, err := json.Marshal(result)
	if err != nil {
		return err
	}
	if err := writePrivate(filepath.Join(root, RemoteUpdateResult), raw); err != nil {
		return err
	}
	_ = os.Remove(filepath.Join(root, remoteUpdateMarker))
	return nil
}

// writePrivate replaces path with a new 0600 file in one step.
func writePrivate(path string, raw []byte) error {
	f, err := os.CreateTemp(filepath.Dir(path), "."+filepath.Base(path)+"-*")
	if err != nil {
		return err
	}
	name := f.Name()
	if err := f.Chmod(0o600); err != nil && runtime.GOOS != "windows" {
		f.Close()
		os.Remove(name)
		return err
	}
	if _, err := f.Write(raw); err != nil {
		f.Close()
		os.Remove(name)
		return err
	}
	if err := f.Close(); err != nil {
		os.Remove(name)
		return err
	}
	if err := os.Rename(name, path); err != nil {
		os.Remove(name)
		return err
	}
	return nil
}

func readUpdateFile(path string) (RemoteUpdate, bool) {
	raw, err := os.ReadFile(path)
	if err != nil || len(raw) > 64<<10 {
		return RemoteUpdate{}, false
	}
	var r RemoteUpdate
	if json.Unmarshal(raw, &r) != nil || r.ID == "" {
		return RemoteUpdate{}, false
	}
	if (r.Broker == "") != (r.Peer == "") {
		return RemoteUpdate{}, false
	}
	return r, true
}

// updateBusy reports an update helper that has not reported yet, or a
// result not sent yet.
func (s *Supervisor) updateBusy() bool {
	for _, name := range []string{remoteUpdateMarker, RemoteUpdateResult} {
		if _, err := os.Lstat(filepath.Join(s.root, name)); !errors.Is(err, os.ErrNotExist) {
			return true
		}
	}
	return false
}

// answerUpdateRequests answers the other computers' requests to update
// this computer and starts a queued update once live work has ended. It
// returns a problem for the window, or "".
func (s *Supervisor) answerUpdateRequests(broker string) string {
	if p := s.sendUpdateResult(); p != "" {
		return p
	}
	cancellations, err := s.store.UpdateCancellations(broker)
	if err != nil {
		return "отмена обновления не читается: " + err.Error()
	}
	if len(cancellations) > 0 && s.server != nil {
		defer s.server.NotifyPresence()
	}
	for _, r := range cancellations {
		if err := s.store.FinishUpdateCancellation(r, s.updateBusy()); err != nil {
			return "отмена обновления не записана: " + err.Error()
		}
	}
	reqs, err := s.store.NetUpdateRequests(broker)
	if err != nil {
		return "запросы обновления не читаются: " + err.Error()
	}
	if len(reqs) > 0 && s.server != nil {
		defer s.server.NotifyPresence()
	}
	for _, r := range reqs {
		if p := s.acceptUpdateRequest(r); p != "" {
			return p
		}
	}
	if p := s.autoUpdate(); p != "" {
		return p
	}
	return s.startQueuedUpdate(time.Now())
}

// acceptUpdateRequest records a request: a hard refusal, a queue until live
// work ends, or an immediate start.
func (s *Supervisor) acceptUpdateRequest(r core.NetUpdateRequest) string {
	if refusal := s.updateHardRefusal(); refusal != "" {
		if err := s.store.ReplyNetUpdate(r, core.UpdateRefused, "", refusal); err != nil {
			return "ответ на запрос обновления не записан: " + err.Error()
		}
		return ""
	}
	program := ProgramPath(s.root)
	if program == "" {
		if err := s.store.ReplyNetUpdate(r, core.UpdateRefused, "", updateRefusedProgram); err != nil {
			return "ответ на запрос обновления не записан: " + err.Error()
		}
		return ""
	}
	if s.updateBusy() {
		if err := s.store.ReplyNetUpdate(r, core.UpdateRefused, "", updateRefusedBusy); err != nil {
			return "ответ на запрос обновления не записан: " + err.Error()
		}
		return ""
	}
	if err := s.store.RememberPendingUpdate(r); err != nil {
		if err := s.store.ReplyNetUpdate(r, core.UpdateRefused, "", updateRefusedBusy); err != nil {
			return "ответ на запрос обновления не записан: " + err.Error()
		}
		return ""
	}
	n, err := s.store.LiveWork()
	if err != nil {
		if err := s.store.ReplyNetUpdate(r, core.UpdateFailed, "", "задачи на компьютере не читаются: "+err.Error()); err != nil {
			return "ответ на запрос обновления не записан: " + err.Error()
		}
		_ = s.store.ClearPendingUpdate(r.ID)
		return ""
	}
	if n > 0 {
		tasks, _ := s.store.LiveWorkTasks(3)
		if err := s.store.ReplyNetUpdate(r, core.UpdateQueued, "", updateQueuedText(n, tasks)); err != nil {
			return "ответ на запрос обновления не записан: " + err.Error()
		}
		return ""
	}
	return s.launchPendingUpdate(r, program, true)
}

func updateQueuedText(n int, tasks []core.ActiveTask) string {
	return fmt.Sprintf("На компьютере идут задачи (%d). Компьютер ждёт завершения задач до 5 минут. Если установка не начнётся, запрос будет снят.", n) + updateTaskList(n, tasks)
}

func updateTaskList(n int, tasks []core.ActiveTask) string {
	if len(tasks) == 0 {
		return ""
	}
	names := make([]string, 0, len(tasks))
	for _, t := range tasks {
		title := []rune(t.Title)
		if len(title) > 60 {
			title = append(title[:59], '…')
		}
		names = append(names, "«"+string(title)+"» ("+activeStateName(t.State)+")")
	}
	text := " " + strings.Join(names, ", ")
	if n > len(tasks) {
		text += fmt.Sprintf(" и ещё %d", n-len(tasks))
	}
	return text + "."
}

func (s *Supervisor) launchPendingUpdate(r core.NetUpdateRequest, program string, first bool) string {
	if s.server != nil {
		defer s.server.NotifyPresence()
	}
	job := RemoteUpdate{Broker: r.Broker, Peer: r.Peer, ID: r.ID}
	raw, _ := json.Marshal(job)
	marker := filepath.Join(s.root, remoteUpdateMarker)
	f, err := os.OpenFile(marker, os.O_WRONLY|os.O_CREATE|os.O_EXCL, 0o600)
	if err != nil {
		if err := s.store.ReplyNetUpdate(r, core.UpdateRefused, "", updateRefusedBusy); err != nil {
			return "ответ на запрос обновления не записан: " + err.Error()
		}
		return ""
	}
	_, werr := f.Write(raw)
	if cerr := f.Close(); werr == nil {
		werr = cerr
	}
	if werr != nil {
		_ = os.Remove(marker)
		if err := s.store.ReplyNetUpdate(r, core.UpdateFailed, "", "обновление не начато: "+werr.Error()); err != nil {
			return "ответ на запрос обновления не записан: " + err.Error()
		}
		_ = s.store.ClearPendingUpdate(r.ID)
		return ""
	}
	if r.Broker != "" {
		var err error
		if first {
			err = s.store.ReplyNetUpdate(r, core.UpdateUpdating, "", "")
		} else {
			err = s.store.SendUpdateReply(r, core.UpdateUpdating, "", "")
		}
		if err != nil {
			_ = os.Remove(marker)
			return "ответ на запрос обновления не записан: " + err.Error()
		}
	} else if r.Project != "" {
		_ = s.store.RecordMessengerUpdate(r.Project, core.UpdateUpdating, "", "")
	}
	if err := s.startUpdate(program, job); err != nil {
		_ = os.Remove(marker)
		if r.Broker == "" {
			if err := s.store.FinishPendingUpdate(r.ID, core.UpdateFailed, "", "помощник обновления не запустился: "+err.Error()); err != nil {
				return "результат обновления не записан: " + err.Error()
			}
			return ""
		}
		_ = s.store.ClearPendingUpdate(r.ID)
		if err := s.store.FinishNetUpdate(r.Broker, r.Peer, r.ID, core.UpdateFailed, "", "помощник обновления не запустился: "+err.Error()); err != nil {
			return "результат обновления не записан: " + err.Error()
		}
	}
	return ""
}

func (s *Supervisor) startQueuedUpdate(now time.Time) string {
	p, ok, err := s.store.PendingUpdate()
	if err != nil {
		return "очередь обновления не читается: " + err.Error()
	}
	if !ok || s.updateBusy() {
		return ""
	}
	if order, known := buildinfo.CompareVersions(p.Target, buildinfo.Version); known && order <= 0 {
		if err := s.store.FinishPendingUpdate(p.ID, core.UpdateDone, buildinfo.Version, "запрошенная версия уже установлена"); err != nil {
			return "результат обновления не записан: " + err.Error()
		}
		return ""
	}
	created, err := time.Parse(time.RFC3339Nano, p.CreatedAt)
	if err != nil {
		return "время запроса обновления не читается: " + err.Error()
	}
	if now.Sub(created) >= 5*time.Minute {
		if s.server != nil {
			defer s.server.NotifyPresence()
		}
		// Refused is a terminal reply understood even by pre-cancellation clients.
		if err := s.store.FinishPendingUpdate(p.ID, core.UpdateRefused, "", "Установка не началась за 5 минут. Запрос снят, обновление можно запросить снова."); err != nil {
			return "результат обновления не записан: " + err.Error()
		}
		return ""
	}
	if n, err := s.store.LiveWork(); err != nil {
		return "задачи на компьютере не читаются: " + err.Error()
	} else if n > 0 {
		return ""
	}
	if refusal := s.updateHardRefusal(); refusal != "" {
		if p.Broker == "" {
			_ = s.store.FinishPendingUpdate(p.ID, core.UpdateRefused, "", refusal)
			return ""
		}
		_ = s.store.ClearPendingUpdate(p.ID)
		if err := s.store.FinishNetUpdate(p.Broker, p.Peer, p.ID, core.UpdateRefused, "", refusal); err != nil {
			return "результат обновления не записан: " + err.Error()
		}
		return ""
	}
	program := ProgramPath(s.root)
	if program == "" {
		if p.Broker == "" {
			_ = s.store.FinishPendingUpdate(p.ID, core.UpdateRefused, "", updateRefusedProgram)
			return ""
		}
		_ = s.store.ClearPendingUpdate(p.ID)
		if err := s.store.FinishNetUpdate(p.Broker, p.Peer, p.ID, core.UpdateRefused, "", updateRefusedProgram); err != nil {
			return "результат обновления не записан: " + err.Error()
		}
		return ""
	}
	return s.launchPendingUpdate(core.NetUpdateRequest{Broker: p.Broker, Peer: p.Peer, ID: p.ID, Project: p.Project}, program, false)
}

// updateHardRefusal is the reason this computer cannot be updated at all,
// or "". Live work is not a refusal: the request is queued.
func (s *Supervisor) updateHardRefusal() string {
	switch {
	case updateOS == "darwin":
		return updateRefusedMac
	case updateOS != "windows" && updateOS != "linux":
		return updateRefusedOS
	case s.startUpdate == nil:
		return updateRefusedUnsupported
	}
	return ""
}

// updateRefusal is the reason this computer cannot start installing now.
func (s *Supervisor) updateRefusal() string {
	if refusal := s.updateHardRefusal(); refusal != "" {
		return refusal
	}
	if n, err := s.store.LiveWork(); err != nil {
		return "задачи на компьютере не читаются: " + err.Error()
	} else if n > 0 {
		tasks, _ := s.store.LiveWorkTasks(3)
		return updateRefusedTasks(n, tasks)
	}
	if s.updateBusy() {
		return updateRefusedBusy
	}
	return ""
}

// sendUpdateResult sends the helper's final result, if it wrote one, and
// answers as failed a helper that never reported.
func (s *Supervisor) sendUpdateResult() string {
	resultPath := filepath.Join(s.root, RemoteUpdateResult)
	marker := filepath.Join(s.root, remoteUpdateMarker)
	if _, err := os.Lstat(resultPath); err == nil {
		if s.server != nil {
			defer s.server.NotifyPresence()
		}
		r, ok := readUpdateFile(resultPath)
		if ok && r.State != core.UpdateUpdating {
			var send error
			if r.Broker == "" {
				send = s.store.FinishPendingUpdate(r.ID, r.State, r.Version, r.Text)
			} else {
				send = s.store.FinishNetUpdate(r.Broker, r.Peer, r.ID, r.State, r.Version, r.Text)
				_ = s.store.ClearPendingUpdate(r.ID)
			}
			if send != nil && !errors.Is(send, core.ErrRejected) {
				return "результат обновления не отправлен: " + send.Error()
			}
		}
		_ = os.Remove(resultPath)
		if m, mok := readUpdateFile(marker); mok && m.ID == r.ID {
			_ = os.Remove(marker)
		}
		return ""
	}
	fi, err := os.Lstat(marker)
	if err != nil || time.Since(fi.ModTime()) < updateMarkerAge {
		return ""
	}
	if m, ok := readUpdateFile(marker); ok {
		why := "помощник обновления не сообщил результат; проверьте версию программы на том компьютере"
		var send error
		if m.Broker == "" {
			send = s.store.FinishPendingUpdate(m.ID, core.UpdateFailed, "", why)
		} else {
			send = s.store.FinishNetUpdate(m.Broker, m.Peer, m.ID, core.UpdateFailed, "", why)
			_ = s.store.ClearPendingUpdate(m.ID)
		}
		if send != nil && !errors.Is(send, core.ErrRejected) {
			return "результат обновления не отправлен: " + send.Error()
		}
	}
	_ = os.Remove(marker)
	return ""
}
