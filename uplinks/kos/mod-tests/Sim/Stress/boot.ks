// Reaches, on every pass of its loop, everything kOS.Safe keeps for all CPUs at once.
// __SID__ is the session's own number, so no two sessions write, draw or compile the same thing.
set sid to __SID__.
lock throttle to max(0, 1 - ship:altitude / (2000 + sid * 100)).
lock steering to heading(90, max(0, 90 - ship:altitude / (10 + sid))).
// kOS keeps seeded generators in one table for every CPU, so each session takes a key of its own.
randomseed("seed" + sid, 100 + sid).
set i to 0.
until i >= __PASSES__ {
  set height to round(ship:altitude).
  log "s" + sid + " i" + i to "flight.log".
  log "s" + sid + " i" + i to "0:/shared.log".
  set wrote to lexicon("sid", sid, "i", i, "height", height, "name", "session " + sid, "values", list(sid, i, sid * i + 0.5)).
  writejson(wrote, "state.json").
  set got to readjson("state.json").
  if got["sid"] <> sid or got["i"] <> i or got["height"] <> height or got["name"] <> "session " + sid or got["values"]:length <> 3 or got["values"][2] <> sid * i + 0.5 {
    print "BAD json " + i.
  }
  set drawn to random("seed" + sid).
  // The unseeded draw differs from run to run by design, so only its range is checked.
  set loose to random().
  if loose < 0 or loose >= 1 { print "BAD random " + loose. }
  runpath("extra.ks", i).
  __COMPILED__
  print "pass " + i + " " + height + " " + round(drawn, 12).
  set i to i + 1.
}
print "flight " + open("flight.log"):readall:string:length.
print "extra " + open("extra.log"):readall:string:length.
print "shared " + open("0:/shared.log"):readall:string:replace(char(10), "|").
print "done".
wait until false.
