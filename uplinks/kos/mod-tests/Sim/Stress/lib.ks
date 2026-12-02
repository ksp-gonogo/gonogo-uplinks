// Compiled to a .ksm on every pass. Its literals are the session's own, so a file packed
// with another session's argument buffer answers wrongly or fails to load.
parameter i.
set words to list(
  "alpha-__SID__", "bravo-__SID__", "charlie-__SID__", "delta-__SID__", "echo-__SID__", "foxtrot-__SID__",
  "golf-__SID__", "hotel-__SID__", "india-__SID__", "juliett-__SID__", "kilo-__SID__", "lima-__SID__").
set numbers to list(__SID__001, __SID__002, __SID__003, __SID__004, __SID__005, __SID__006, __SID__007, __SID__008).
set total to 0.
for n in numbers { set total to total + n. }
set joined to "".
for w in words { set joined to joined + w + ";". }
print "lib " + i + " " + total + " " + joined.
