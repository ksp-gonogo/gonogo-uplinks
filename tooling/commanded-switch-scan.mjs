import { ts } from "./client-typescript.mjs";

/**
 * Finds an on and off game command that is drawn as a button.
 *
 * It looks for the behaviour rather than for a component, because a button
 * that sends the opposite of what it shows, and a Start button beside a Stop
 * button, can both be built out of any button at all.
 *
 * Known blind spots: a command handed through a wrapper component is seen at
 * the wrapper and not at each use, and a pair split across two components or
 * two files is not matched.
 */

const OPPOSITES = [
  ["start", "stop"],
  ["on", "off"],
  ["arm", "disarm"],
  ["engage", "disengage"],
  ["activate", "deactivate"],
  ["enable", "disable"],
  ["set", "clear"],
  ["open", "close"],
];

const RELATIVE_VERB = /^(toggle|reverse|flip|invert)/i;
const FACE_ATTRIBUTES = ["pressed", "aria-pressed", "aria-label", "title"];
const PRESSED_ATTRIBUTES = ["pressed", "aria-pressed"];
/** How many aliases a state is followed through before its own name is taken. */
const ALIAS_DEPTH = 4;

const isButtonTag = (tag) => tag === "button" || /Button$/.test(tag);

/** Every node under `node` that `test` accepts, the node itself included. */
function findAll(node, test, intoFunctions = true) {
  const found = [];
  const visit = (n) => {
    if (!intoFunctions && ts.isFunctionLike(n)) return;
    if (test(n)) found.push(n);
    ts.forEachChild(n, visit);
  };
  if (node) visit(node);
  return found;
}

const isNegation = (n) =>
  ts.isPrefixUnaryExpression(n) &&
  n.operator === ts.SyntaxKind.ExclamationToken;

const isOpening = (n) =>
  ts.isJsxOpeningElement(n) || ts.isJsxSelfClosingElement(n);

/** `value === choice`: one of several choices, which is not an on and off state. */
const isOneOfSeveral = (n) =>
  ts.isBinaryExpression(n) &&
  n.operatorToken.kind === ts.SyntaxKind.EqualsEqualsEqualsToken &&
  (ts.isIdentifier(n.right) || ts.isPropertyAccessExpression(n.right)) &&
  n.right.getText() !== "undefined";

const hasWord = (text, word) =>
  new RegExp(`(^|[^a-z])${word}|${word[0].toUpperCase()}${word.slice(1)}`).test(
    text,
  );

function areOpposites(a, b) {
  const matches = (x, y, on, off) =>
    hasWord(x, on) && !hasWord(x, off) && hasWord(y, off);
  return OPPOSITES.some(
    ([on, off]) => matches(a, b, on, off) || matches(b, a, on, off),
  );
}

/** Whether two sets of state names share one. */
const overlap = (a, b) => [...a].some((name) => b.has(name));

/** Every on and off command one source file draws as a button. */
export function commandedButtonsIn(fileName, source) {
  const file = ts.createSourceFile(
    fileName,
    source,
    ts.ScriptTarget.Latest,
    true,
    fileName.endsWith("x") ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
  );
  const findings = [];
  const lineOf = (n) =>
    file.getLineAndCharacterOfPosition(n.getStart(file)).line + 1;
  const report = (n, rule, why) => {
    const line = lineOf(n);
    if (findings.some((f) => f.line === line)) return;
    findings.push({ line, rule, why });
  };

  const initializers = new Map();
  const isDeclaration = (n) => ts.isVariableDeclaration(n);
  for (const { name, initializer } of findAll(file, isDeclaration)) {
    if (!initializer || !ts.isIdentifier(name)) continue;
    const known = initializers.get(name.text) ?? [];
    initializers.set(name.text, [...known, initializer]);
  }

  /** What a name was set to, taken from the innermost scope that holds it. */
  function initializerOf(id) {
    let best;
    let bestSpan = Number.POSITIVE_INFINITY;
    for (const candidate of initializers.get(id.text) ?? []) {
      let scope = candidate;
      while (!ts.isBlock(scope) && !ts.isSourceFile(scope))
        scope = scope.parent;
      const span = scope.end - scope.pos;
      if (scope.pos > id.pos || scope.end < id.end || span >= bestSpan)
        continue;
      best = candidate;
      bestSpan = span;
    }
    return best;
  }

  const resolved = (e) => (ts.isIdentifier(e) && initializerOf(e)) || e;

  /** The states an expression rests on, with local aliases followed. */
  function statesIn(node, into = new Set(), depth = 0) {
    const visit = (n) => {
      if (ts.isArrowFunction(n) || ts.isFunctionExpression(n)) return;
      if (ts.isPropertyAccessExpression(n)) {
        into.add(n.getText(file).replace(/[?\s]/g, ""));
        return;
      }
      if (ts.isCallExpression(n)) {
        n.arguments.forEach(visit);
        return;
      }
      if (!ts.isIdentifier(n)) {
        ts.forEachChild(n, visit);
        return;
      }
      const value = depth < ALIAS_DEPTH ? initializerOf(n) : undefined;
      if (value && !ts.isCallExpression(value) && !ts.isArrowFunction(value)) {
        statesIn(value, into, depth + 1);
        return;
      }
      into.add(n.text);
    };
    visit(node);
    into.delete("undefined");
    return into;
  }

  /** The conditionals in an expression, including one held in a variable. */
  function conditionalsIn(node) {
    const held = findAll(node, ts.isIdentifier)
      .map(initializerOf)
      .filter((v) => v !== undefined)
      .filter(ts.isConditionalExpression);
    return [...findAll(node, ts.isConditionalExpression), ...held];
  }

  function statesTurnedOn(conditionals) {
    const states = new Set();
    for (const c of conditionals) statesIn(c.condition, states);
    return states;
  }

  /** A command without the arguments bound to it. */
  function handleOf(command) {
    let e = command;
    while (
      ts.isCallExpression(e) &&
      ts.isPropertyAccessExpression(e.expression) &&
      /^(with|toArgs)$/.test(e.expression.name.text)
    )
      e = e.expression.expression;
    return e;
  }

  /** The Topic a command handle was made for, when this file says. */
  function topicOf(handle) {
    let e = handle;
    for (let step = 0; step < ALIAS_DEPTH && e; step++) {
      if (ts.isPropertyAccessExpression(e)) {
        e = e.expression;
        continue;
      }
      if (ts.isIdentifier(e)) {
        e = initializerOf(e);
        continue;
      }
      if (!ts.isCallExpression(e)) return undefined;
      const topic = e.arguments[0];
      if (
        /^use\w*Command/.test(e.expression.getText(file)) &&
        topic &&
        ts.isStringLiteralLike(topic)
      )
        return topic.text;
      e = e.expression;
    }
    return undefined;
  }

  function verbOf(command) {
    const handle = handleOf(command);
    const topic = topicOf(handle);
    if (topic) return topic.slice(topic.lastIndexOf(".") + 1);
    if (ts.isPropertyAccessExpression(handle)) return handle.name.text;
    return handle.getText(file).split("(")[0];
  }

  /** The arguments bound to a command by `with` and `toArgs`. */
  function boundArguments(command) {
    const bound = [];
    let e = command;
    while (
      ts.isCallExpression(e) &&
      ts.isPropertyAccessExpression(e.expression)
    ) {
      if (e.arguments[0]) bound.push(e.arguments[0]);
      e = e.expression.expression;
    }
    return bound;
  }

  function literalFlags(command) {
    const flags = new Map();
    for (const p of findAll(command, ts.isPropertyAssignment)) {
      const { kind } = p.initializer;
      if (kind === ts.SyntaxKind.TrueKeyword)
        flags.set(p.name.getText(file), true);
      if (kind === ts.SyntaxKind.FalseKeyword)
        flags.set(p.name.getText(file), false);
    }
    return flags;
  }

  function attribute(o, name) {
    for (const a of o.attributes.properties) {
      if (!ts.isJsxAttribute(a) || a.name.getText(file) !== name) continue;
      const { initializer } = a;
      if (!initializer) return undefined;
      return ts.isJsxExpression(initializer)
        ? initializer.expression
        : initializer;
    }
    return undefined;
  }

  const buttons = [];

  function checkButton(o) {
    const given = attribute(o, "command");
    if (!given) return;
    if (o.tagName.getText(file) === "ToggleButton") {
      report(o, "one toggle button", "one ToggleButton sends a command");
      return;
    }
    const command = resolved(given);
    buttons.push({ opening: o, command });

    const args = boundArguments(command);
    const [negation] = args.flatMap((a) => findAll(a, isNegation, false));
    if (negation) {
      report(
        o,
        "sends the opposite",
        `the command sends !${negation.operand.getText(file)}`,
      );
      return;
    }

    const pressed = PRESSED_ATTRIBUTES.map((name) => attribute(o, name)).filter(
      (e) => e !== undefined && !isOneOfSeveral(e),
    );
    const face = FACE_ATTRIBUTES.map((name) => attribute(o, name)).filter(
      (e) => e !== undefined,
    );
    if (ts.isJsxElement(o.parent)) face.push(...o.parent.children);
    const shown = statesTurnedOn(face.flatMap(conditionalsIn));
    for (const p of pressed) statesIn(p, shown);
    const sent = statesTurnedOn([
      ...[command, handleOf(command)].filter(ts.isConditionalExpression),
      ...args.flatMap((a) => findAll(a, ts.isConditionalExpression, false)),
    ]);
    if (overlap(sent, shown)) {
      report(
        o,
        "label follows the command",
        `the label and the command both turn on ${[...sent].join()}`,
      );
      return;
    }
    if (pressed.length > 0) {
      report(
        o,
        "label follows the command",
        "a pressed button sends a command",
      );
      return;
    }
    const verb = verbOf(command);
    if (RELATIVE_VERB.test(verb))
      report(o, "relative command", `a relative command: ${verb}`);
  }

  /** A control described as an object, for a tiny tile or a contribution slot. */
  function checkContributed(o) {
    const members = new Map();
    for (const p of o.properties) {
      if (ts.isPropertyAssignment(p))
        members.set(p.name.getText(file), p.initializer);
      if (ts.isShorthandPropertyAssignment(p)) members.set(p.name.text, p.name);
    }
    const label = members.get("label");
    const command = members.get("command");
    if (!label || members.has("paddle") || members.has("switch")) return;
    const isLitPress = ["title", "active", "onPress"].every((k) =>
      members.has(k),
    );
    if (isLitPress) {
      report(o, "one toggle button", "a lit tiny button sends on a press");
      return;
    }
    if (!command) return;
    const sent = statesTurnedOn(conditionalsIn(command));
    if (overlap(statesTurnedOn(conditionalsIn(label)), sent)) {
      report(
        o,
        "contributed control",
        `the label and the command both turn on ${[...sent].join()}`,
      );
      return;
    }
    const value = resolved(command);
    if (
      ts.isCallExpression(value) &&
      /\.toArgs$/.test(value.expression.getText(file))
    )
      report(o, "one toggle button", "one described button sends both values");
  }

  /** A local function that draws a command button, called with true and with false. */
  function checkHelper(d) {
    const { name, initializer } = d;
    if (!initializer || !ts.isIdentifier(name)) return;
    if (!ts.isArrowFunction(initializer)) return;
    const drawsButton = findAll(initializer, isOpening).some(
      (o) =>
        isButtonTag(o.tagName.getText(file)) &&
        attribute(o, "command") !== undefined,
    );
    if (!drawsButton) return;
    const given = findAll(file, ts.isCallExpression)
      .filter((c) => c.expression.getText(file) === name.text)
      .flatMap((c) => c.arguments.map((a) => a.kind));
    if (
      given.includes(ts.SyntaxKind.TrueKeyword) &&
      given.includes(ts.SyntaxKind.FalseKeyword)
    )
      report(d, "helper pair", `${name.text} draws a button for each side`);
  }

  function componentOf(node) {
    let n = node;
    while (n) {
      const isCallback = n.parent && ts.isCallExpression(n.parent);
      if (ts.isFunctionLike(n) && "body" in n && n.body && !isCallback)
        return n;
      n = n.parent;
    }
    return file;
  }

  function checkPair(a, b) {
    if (componentOf(a.opening) !== componentOf(b.opening)) return;
    const other = `the other is at line ${lineOf(b.opening)}`;
    const handle = handleOf(a.command).getText(file);
    const flags = literalFlags(b.command);
    const flips =
      handle === handleOf(b.command).getText(file) &&
      [...literalFlags(a.command)].some(
        ([key, on]) => flags.has(key) && flags.get(key) !== on,
      );
    if (flips) {
      report(
        a.opening,
        "opposite pair",
        `two buttons send ${handle} true and false, ${other}`,
      );
      return;
    }
    const verbs = [verbOf(a.command), verbOf(b.command)];
    if (areOpposites(verbs[0], verbs[1]))
      report(
        a.opening,
        "opposite pair",
        `${verbs.join(" and ")} are two buttons, ${other}`,
      );
  }

  /** Whether a change handler sets the same value however it is pressed. */
  function setsOneValue(handler) {
    if (!handler || !ts.isArrowFunction(handler)) return false;
    const { body, parameters } = handler;
    if (parameters.length > 0 || !ts.isCallExpression(body)) return false;
    if (RELATIVE_VERB.test(body.expression.getText(file))) return false;
    return (
      findAll(body, isNegation).length === 0 &&
      findAll(body, ts.isConditionalExpression).length === 0
    );
  }

  /** A Switch that can only be turned on is one entry of a pick-one list. */
  function checkSwitch(o) {
    const checked = attribute(o, "checked");
    if (
      setsOneValue(attribute(o, "onChange")) ||
      (checked && isOneOfSeveral(checked))
    )
      report(o, "switch as a list", "a Switch picks one of several choices");
  }

  const visit = (n) => {
    if (isOpening(n)) {
      const tag = n.tagName.getText(file);
      if (isButtonTag(tag)) checkButton(n);
      if (tag === "Switch") checkSwitch(n);
    }
    if (ts.isObjectLiteralExpression(n)) checkContributed(n);
    if (ts.isVariableDeclaration(n)) checkHelper(n);
    ts.forEachChild(n, visit);
  };
  visit(file);
  buttons.forEach((a, i) => {
    for (const b of buttons.slice(i + 1)) checkPair(a, b);
  });
  return findings.sort((a, b) => a.line - b.line);
}

/** One of each shape the scan refuses, which every run must find. */
export const PLANTED = {
  "a ToggleButton with a command": {
    rule: "one toggle button",
    source: `const W = () => { const s = useCommand("k.send"); return <ToggleButton command={s.toArgs((flag) => ({ flag }))} state={file?.sendFlagged}>{(x) => (x ? "Queued" : "Send")}</ToggleButton>; };`,
  },
  "a button that sends the opposite of its reading": {
    rule: "sends the opposite",
    source: `const W = ({ c }) => { const h = useCommand("complex.rush"); const rushing = c.isRushing === true; return <Button command={h.with({ id: 1, rushing: !rushing })} pressed={rushing}>{rushing ? "Stop rushing" : "Rush"}</Button>; };`,
  },
  "a Start button or a Stop button": {
    rule: "opposite pair",
    source: `const W = ({ r }) => { const a = useCommand("v.converter.start"); const b = useCommand("v.converter.stop"); return r ? <Button command={b.with({})}>Stop</Button> : <Button command={a.with({})}>Start</Button>; };`,
  },
  "an On button beside an Off button": {
    rule: "opposite pair",
    source: `const W = () => { const h = useCommand("k.device.set"); return <><Button command={h.with({ on: true })}>On</Button><Button command={h.with({ on: false })}>Off</Button></>; };`,
  },
  "a start and stop pair of handles passed in": {
    rule: "opposite pair",
    source: `const W = ({ r, handles }) => r ? <Button command={handles.stop.with({})}>Stop</Button> : <Button command={handles.start.with({})}>Start</Button>;`,
  },
  "one button that swaps its command": {
    rule: "label follows the command",
    source: `const W = ({ armed }) => { const a = useCommand("x.arm"), d = useCommand("x.disarm"); return <Button command={armed ? d : a}>{armed ? "Disarm" : "Arm"}</Button>; };`,
  },
  "a pressed button that sends a command": {
    rule: "label follows the command",
    source: `const W = ({ on }) => { const a = useCommand("x.lamp"); return <Button pressed={on} command={a}>Lamp</Button>; };`,
  },
  "a helper called for each side": {
    rule: "helper pair",
    source: `const W = () => { const h = useCommand("k.script.set"); const setTo = (state, w) => <Button command={h.with({ state })}>{w}</Button>; return <>{setTo(true, "on")}{setTo(false, "off")}</>; };`,
  },
  "a relative command": {
    rule: "relative command",
    source: `const W = () => { const h = useCommand("robotics.rotor.reverse"); return <Button command={h.with({ partId: 1 })}>CCW</Button>; };`,
  },
  "a tiny control whose toArgs command is held in a variable": {
    rule: "one toggle button",
    source: `const W = () => { const s = useCommand("v.fbw"); const t = s.toArgs((e) => ({ enabled: e })); return { control: { label: "FBW", command: t, active: true } }; };`,
  },
  "a lit tiny control sent from a press": {
    rule: "one toggle button",
    source: `const c = { control: { label: "ON", active: on, title: "Toggle Gear", onPress: toggle.press } };`,
  },
  "a contributed control that swaps its command": {
    rule: "contributed control",
    source: `const c = (running) => ({ label: running ? "Stop" : "Start", command: running ? "stop" : "start" });`,
  },
  "a Switch that can only be turned on": {
    rule: "switch as a list",
    source: `const W = ({ staff, setStaff }) => <Switch checked={!staff} label="researchers" onChange={() => setStaff(true)} />;`,
  },
  "a Switch for each choice in a list": {
    rule: "switch as a list",
    source: `const W = ({ mode, setMode }) => MODES.map((m) => <Switch key={m} checked={mode === m} onChange={() => setMode(m)} label={m} />);`,
  },
};

/** Shapes that look close and are right, which every run must leave alone. */
export const ALLOWED = {
  "a one-shot": `const W = () => { const s = useCommand("vessel.stage"); return <Button command={s}>Stage</Button>; };`,
  "a one-shot whose label varies": `const W = ({ cost }) => { const s = useCommand("t.research"); return <Button command={s.with({ id: 1 })}>{cost ? "Research" : "Research free"}</Button>; };`,
  "one of several settings": `const W = ({ m }) => { const s = useCommand("v.sas"); return MODES.map((mode) => <Button pressed={m === mode} command={s.with({ mode })}>{mode}</Button>); };`,
  "a paddle": `const W = ({ on }) => { const s = useCommand("v.gear"); return <CommandedPaddle state={on} on={s.with({ v: true })} off={s.with({ v: false })} />; };`,
  "a tiny control given a paddle": `const c = (on, s) => ({ label: on ? "ON" : "OFF", command: on ? s.stop : s.start, paddle: { on: s.start, off: s.stop, state: on } });`,
  "a contributed control given a switch": `const c = (on) => ({ label: "Goo", command: "s.start", switch: { state: on, off: { command: "s.stop" } } });`,
  "a view toggle that sends nothing": `const W = () => { const [o, setO] = useState(false); return <Button onClick={() => setO(!o)}>{o ? "Hide" : "Show"}</Button>; };`,
  "a Switch that flips one setting": `const W = ({ on, setOn }) => <Switch checked={on} onChange={() => setOn(!on)} label="Sound" />;`,
  "a Switch that calls a named toggle": `const W = ({ p }) => <Switch checked={p.auto} onChange={() => toggleAutoFor(p)} label="Auto" />;`,
  "a lit one-shot": `const c = { control: { label: "1x", active: realtime, title: "Reset", command: warp.with({ rate: 0 }) } };`,
  "a Switch for one setting": `const W = ({ on, setOn }) => <Switch checked={on} onChange={setOn} label="Sound" />;`,
};
