### Before you update

- Needs Gonogo 1.1
- The kOS Script Trigger widget is now Script Runner. A saved layout shows the old one as unavailable: remove it, add Script Runner and set its CPU and script path again
- Scripts return values with `ADDONS:GONOGO:RETURN(value)`, not by printing a `[KOSDATA]` line, so update scripts that return a result
