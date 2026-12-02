package core

import (
	"os"
	"strings"
	"testing"
)

// The owner names this computer for the network; empty goes back to the
// system's name.
func TestComputerName(t *testing.T) {
	f := newTaskFixture(t)
	system, _ := os.Hostname()
	system = networkHostName(system)
	if name, err := f.st.ComputerName(); err != nil || name != system {
		t.Fatalf("default %q %v", name, err)
	}
	if err := f.st.SetComputerName("  Студия  "); err != nil {
		t.Fatal(err)
	}
	if name, _ := f.st.ComputerName(); name != "Студия" {
		t.Fatalf("set %q", name)
	}
	if v, err := f.st.WindowView("", ""); err != nil || v.Name != "Студия" {
		t.Fatalf("window %q %v", v.Name, err)
	}
	for _, bad := range []string{strings.Repeat("я", MaxComputerName+1), "a\nb", "a\x00b"} {
		if err := f.st.SetComputerName(bad); err == nil {
			t.Fatalf("accepted %q", bad)
		}
	}
	if err := f.st.SetComputerName(""); err != nil {
		t.Fatal(err)
	}
	if name, _ := f.st.ComputerName(); name != system {
		t.Fatalf("reset %q", name)
	}
}

func TestNetworkHostName(t *testing.T) {
	for host, want := range map[string]string{"studio.local": "studio.local", "runner." + strings.Repeat("a", 64): "runner", "": "Computer", strings.Repeat("x", 65): "Computer"} {
		if got := networkHostName(host); got != want {
			t.Errorf("networkHostName(%q) = %q, want %q", host, got, want)
		}
	}
}

// A computer that joined a network before the window kept the joining name
// takes that name, but never over one the owner chose (D-061).
func TestAdoptComputerName(t *testing.T) {
	f := newTaskFixture(t)
	if err := f.st.AdoptComputerName("Ноут-Linux"); err != nil {
		t.Fatal(err)
	}
	if name, _ := f.st.ComputerName(); name != "Ноут-Linux" {
		t.Fatalf("adopted %q", name)
	}
	if err := f.st.SetComputerName("Ноутбук"); err != nil {
		t.Fatal(err)
	}
	if err := f.st.AdoptComputerName("Ноут-Linux"); err != nil {
		t.Fatal(err)
	}
	if name, _ := f.st.ComputerName(); name != "Ноутбук" {
		t.Fatalf("owner's name replaced: %q", name)
	}
}
