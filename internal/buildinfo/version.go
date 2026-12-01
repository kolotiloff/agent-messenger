package buildinfo

import (
	"regexp"
	"strconv"
	"strings"
)

const MaxBuild = 999999999

var stableVersion = regexp.MustCompile(`^(0|[1-9][0-9]{0,8})\.(0|[1-9][0-9]{0,8})\.(0|[1-9][0-9]{0,8})$`)
var legacyVersion = regexp.MustCompile(`^[0-9]+\.[0-9]+\.[0-9]+-preview\.([1-9][0-9]{0,8})$`)

func IsStable(version string) bool { return stableVersion.MatchString(version) }

func LegacyBuild(version string) int {
	match := legacyVersion.FindStringSubmatch(version)
	if match == nil {
		return 0
	}
	build, _ := strconv.Atoi(match[1])
	return build
}

func IsRelease(version string) bool { return IsStable(version) || LegacyBuild(version) > 0 }

// CompareVersions compares reported release versions. Legacy releases used the
// sequence as their identity. Stable releases have a separate signed sequence.
func CompareVersions(a, b string) (order int, known bool) {
	a, b = strings.TrimPrefix(a, "v"), strings.TrimPrefix(b, "v")
	aBuild, bBuild := LegacyBuild(a), LegacyBuild(b)
	switch {
	case aBuild > 0 && bBuild > 0:
		return aBuild - bBuild, true
	case aBuild > 0 && IsStable(b):
		return -1, true
	case bBuild > 0 && IsStable(a):
		return 1, true
	case !IsStable(a) || !IsStable(b):
		return 0, false
	}
	aParts, bParts := strings.Split(a, "."), strings.Split(b, ".")
	for i := range aParts {
		x, _ := strconv.Atoi(aParts[i])
		y, _ := strconv.Atoi(bParts[i])
		if x != y {
			return x - y, true
		}
	}
	return 0, true
}

func Older(a, b string) bool {
	order, known := CompareVersions(a, b)
	return known && order < 0
}
