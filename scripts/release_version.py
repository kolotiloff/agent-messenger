"""Validate the public version and independent signed build sequence."""
import argparse
import re

LEGACY = r'(0\.0\.0|[1-9][0-9]*\.(?:0|[1-9][0-9]*)\.(?:0|[1-9][0-9]*))-preview\.([1-9][0-9]{0,8})'
STABLE = r'(?:0|[1-9][0-9]{0,8})(?:\.(?:0|[1-9][0-9]{0,8})){2}'


def release_info(version, build=None):
    match = re.fullmatch(LEGACY, version)
    if match:
        base, suffix = match.groups()
        if build is not None and str(build) != suffix:
            raise ValueError("Legacy version and build do not match")
        display = ("0." + suffix) if base == "0.0.0" else base.removesuffix(".0")
        return display, int(suffix)
    if not re.fullmatch(STABLE, version) or not re.fullmatch(r'[1-9][0-9]{0,8}', str(build)):
        raise ValueError("A stable version and a separate positive build number are required")
    return version, int(build)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("version")
    parser.add_argument("sequence", nargs="?")
    parser.add_argument("--build-number", action="store_true", help="print the build instead of the display version")
    parser.add_argument("--allow-ci", action="store_true", help="allow an unnumbered legacy CI build")
    args = parser.parse_args()
    if args.allow_ci and args.sequence is None and re.fullmatch(r'0\.0\.0-preview\.(?:appci|ci)', args.version):
        print(0 if args.build_number else args.version)
    else:
        display, build = release_info(args.version, args.sequence)
        print(build if args.build_number else display)
