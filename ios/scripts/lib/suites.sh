# shellcheck shell=sh
# The suites Screens.xctestplan runs, one "<suite> <how many tests>" a line, by
# name. They are the classes in UITests that the plan does not skip. Needs
# IOS_DIR, from toolchain.sh.

screen_suites() {
  tests="$IOS_DIR/UITests"
  skipped=$(jq -r '[.testTargets[].skippedTests[]?] | join(" ")' "$tests/TestPlans/Screens.xctestplan") || return 1
  find "$tests" -name '*.swift' -not -path '*/Scratch/*' -exec awk '
    FNR == 1 { suite = "" }
    match($0, /class +[A-Za-z0-9_]+ *: *XCTestCase/) {
      suite = substr($0, RSTART, RLENGTH)
      gsub(/^class +| *:.*$/, "", suite)
      print suite, "suite"
    }
    suite && /^ *(@[A-Za-z]+ +)*func +test[A-Za-z0-9_]*\(/ { print suite, "test" }
  ' {} + | LC_ALL=C sort | awk -v skipped="$skipped" '
    BEGIN { n = split(skipped, names, " "); for (i = 1; i <= n; i++) skip[names[i]] = 1 }
    $1 in skip { next }
    $2 == "suite" { print_last(); last = $1; count = 0; next }
    { count++ }
    END { print_last() }
    function print_last() { if (last) print last, count }
  '
}
