# Finds the touches the simulator lost in what `touch-log keep` wrote
# (design 522). `ios/scripts/touch-log` runs it; its tests are
# test/scripts/ios-touch-log.node.test.ts, over recorded lines.

# "2026-12-30 05:16:50.981040+0000", as seconds since 1970.
def seconds:
  capture("^(?<day>[-0-9]+) (?<time>[:0-9]+)(?<part>\\.[0-9]+)?(?<sign>[-+])(?<hours>[0-9]{2})(?<minutes>[0-9]{2})$")
  | ("\(.day)T\(.time)Z" | fromdateiso8601)
    + ((.part // "0") | tonumber)
    - ((.sign + "1" | tonumber) * ((.hours | tonumber) * 3600 + (.minutes | tonumber) * 60));

# The touchscreen a line is about, which the two kinds of line write
# differently. null when it names none.
def sender: (capture("(sender |id:0x)(?<id>[0-9A-Fa-f]+)").id | ascii_downcase) // null;

# From the log's lines as text. The stream opens with a line that is not JSON,
# and one it was stopped in may be cut short.
#
# XCTest makes a touchscreen for each touch. When the simulator sets one up
# twice, what is left of its touch goes to the wrong one and is refused.
# Neither line proves a loss alone: `refused` counts the second kind. The two
# set-ups run side by side, so either can be logged first.
def touches:
  reduce (split("\n")[] | fromjson? | select(.eventMessage? and .timestamp?)) as $line
    ({touchscreens: 0, lost: []};
      ($line.eventMessage | sender) as $sender
      | if $line.eventMessage | test("^digitizer attached .*transport:Recap") then
          .touchscreens += 1
          | if .twice and .twice.sender != null and .twice.sender != $sender then .twice = null else . end
        elif $line.eventMessage | test("unknown digitizer|from unsupported service") then
          .twice = {at: ($line.timestamp | seconds), sender: $sender, refused: 0}
        elif .twice and ($line.eventMessage | endswith("skipping event")) then
          if .twice.refused == 0 then .lost += [.twice] else . end
          | .twice.refused += 1
          | .lost[-1] = .twice
        else . end)
  | del(.twice);

def clock: strflocaltime("%H:%M:%S");

# One line for each failed test a touch was lost in, then the count. $tests
# are {name, start, seconds}. Only that it was lost is known, not that the
# test failed because of it.
def lines($tests):
  . as $log
  | if .touchscreens == 0 then "touches: the log has none, so a lost one cannot be told"
    else
      ($tests[]
        | . as $test
        | [$log.lost[] | select(.at >= $test.start and .at <= $test.start + $test.seconds)]
        | select(length > 0)
        | "touches: \($test.name) failed, and the simulator lost \(length) of its touches (\(map("\(.at | clock), \(.refused) events refused") | join("; ")))"),
      "touches: the simulator lost \(.lost | length) of \(.touchscreens)"
    end;
