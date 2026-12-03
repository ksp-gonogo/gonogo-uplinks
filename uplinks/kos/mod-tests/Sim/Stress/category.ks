// One loop whose body reaches a single kind of thing kOS.Safe keeps for every CPU at once.
// __SID__ is the session's own number; __SETUP__, __BODY__ and __END__ are filled in by the test.
set sid to __SID__.
lock throttle to max(0, 1 - ship:altitude / (2000 + sid * 100)).
lock steering to heading(90, max(0, 90 - ship:altitude / (10 + sid))).
__SETUP__
set i to 0.
until i >= __PASSES__ {
  set height to round(ship:altitude).
  __BODY__
  print "pass " + i + " " + height.
  set i to i + 1.
}
__END__
print "done".
wait until false.
