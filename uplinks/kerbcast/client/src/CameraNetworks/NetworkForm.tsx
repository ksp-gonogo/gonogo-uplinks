import {
  Badge,
  Button,
  Cluster,
  ConfigForm,
  Disclosure,
  EmptyState,
  Field,
  FieldLabel,
  FilterChip,
  Notice,
  Row,
  SearchBox,
  Select,
  SignalDelayBadge,
  Stack,
  Switch,
  Tag,
  Text,
  TextField,
  useModalSaveBar,
} from "@ksp-gonogo/ui-kit";
import { countRuleMatches, craftMatchesRule, type NetworkNameMatch, type NetworkRule } from "@ksp-gonogo/kerbcast";
import { type ReactNode, useId, useMemo, useState } from "react";
import { styled } from "styled-components";
import type { RuleCraft } from "./definitions.js";
import {
  EMPTY_RULE,
  groupChoices,
  rebaseDraft,
  MAX_MEMBERS,
  MAX_NAME_LENGTH,
  MAX_RULE_TEXT,
  type MemberChoice,
  NAME_MATCH_LABELS,
  type NetworkDraft,
  refusalLabel,
  ruleLabel,
  RULE_TYPES,
  type RuleDraft,
  toRule,
  typeLabel,
  type WatchedCraft,
} from "./model.js";

export interface NetworkFormProps {
  /** The network being edited, or null for a new one. When it changes, what the operator has edited is kept. */
  saved: NetworkDraft | null;
  /** Every place the command centre knows of that can be a member. */
  choices: readonly MemberChoice[];
  /** Every craft the command centre knows of, to be watched. */
  craft: readonly WatchedCraft[];
  /** What a rule is counted over; null where Kerbcast takes no rules, and the rule is then neither shown nor changed. */
  ruleCraft: RuleCraft | null;
  /** One-way delay to where a change of target is sent, in seconds; null when nothing carries it. */
  targetDelaySeconds: number | null;
  /** Saves the draft; resolves with Kerbcast's code when it is refused, else null. */
  onSave: (draft: NetworkDraft) => Promise<string | null>;
  onCancel: () => void;
}

const BLANK: NetworkDraft = { name: "", watch: null, members: [], rule: null };

/**
 * The name, target, members and rule of a camera network. Useful for the operator to
 * make a network or change one. Used by the camera feed's networks dialog.
 */
export function NetworkForm({
  saved,
  choices,
  craft,
  ruleCraft,
  targetDelaySeconds,
  onSave,
  onCancel,
}: Readonly<NetworkFormProps>) {
  const base = saved ?? BLANK;
  const [draft, setDraft] = useState<NetworkDraft>(base);
  const [madeOver, setMadeOver] = useState<NetworkDraft>(base);
  if (madeOver !== base) {
    setMadeOver(base);
    setDraft(rebaseDraft(draft, madeOver, base));
  }
  const [saving, setSaving] = useState(false);
  const [refused, setRefused] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const watchId = useId();
  const set = (change: Partial<NetworkDraft>) => setDraft((d) => ({ ...d, ...change }));
  const chosen = new Set(draft.members);
  const wanted = search.trim().toLowerCase();
  const groups = groupChoices(
    choices.filter((c) => `${c.name} ${c.type}`.toLowerCase().includes(wanted)),
  );
  const toggle = (key: string, on: boolean) =>
    set({ members: on ? [...draft.members, key] : draft.members.filter((k) => k !== key) });

  const cancel = useMemo(
    () => (
      <Button type="button" onClick={onCancel}>
        Cancel
      </Button>
    ),
    [onCancel],
  );
  useModalSaveBar({
    value: draft,
    saved: base,
    saveLabel: saved ? "Save" : "Create",
    extra: cancel,
    disabled:
      saving ||
      (chosen.size === 0 && draft.rule === null) ||
      chosen.size > MAX_MEMBERS ||
      /* Only a rule that can be seen here can be finished here. */
      (ruleCraft !== null && draft.rule !== null && toRule(draft.rule) === null),
    onSave: async () => {
      setSaving(true);
      setRefused(null);
      setRefused(await onSave(draft));
      setSaving(false);
    },
  });

  return (
    <ConfigForm>
      {refused !== null && (
        <Notice tone="nogo" title="Not saved">
          {refusalLabel(refused)}
        </Notice>
      )}
      <TextField
        label="Name"
        value={draft.name}
        maxLength={MAX_NAME_LENGTH}
        placeholder="Camera network"
        onChange={(name) => set({ name })}
      />
      <Field>
        <FieldLabel htmlFor={watchId}>Watches</FieldLabel>
        <Select
          id={watchId}
          value={draft.watch ?? ""}
          onChange={(e) => set({ watch: e.target.value === "" ? null : Number(e.target.value) })}
        >
          <option value="">Active craft</option>
          {craft.map((c) => (
            <option key={c.persistentId} value={c.persistentId}>
              {c.name}
            </option>
          ))}
        </Select>
        {saved && draft.watch !== saved.watch && targetDelaySeconds !== null && (
          <div style={{ width: "fit-content" }}>
            <SignalDelayBadge oneWaySeconds={targetDelaySeconds} />
          </div>
        )}
      </Field>
      {ruleCraft && (
        <RuleSection rule={draft.rule} craft={ruleCraft} onChange={(rule) => set({ rule })} />
      )}
      <Stack gap="related">
        <FieldLabel as="span">
          Members {chosen.size > MAX_MEMBERS ? `${chosen.size} of ${MAX_MEMBERS}` : chosen.size}
        </FieldLabel>
        <SearchBox
          value={search}
          onChange={setSearch}
          aria-label="Find a member"
          placeholder="Name or type"
        />
        {groups.length === 0 && <EmptyState>Nothing found</EmptyState>}
        {groups.map((group) => (
          <Stack key={group.heading} gap="rows" role="group" aria-label={group.heading}>
            <Text level="muted" size="xs">
              {group.heading}
            </Text>
            {group.choices.map((choice) => (
              <ChoiceRow
                key={choice.key}
                choice={choice}
                checked={chosen.has(choice.key)}
                onChange={(on) => toggle(choice.key, on)}
              />
            ))}
          </Stack>
        ))}
      </Stack>
    </ConfigForm>
  );
}

/* A rule with no term set is no rule, so clearing the last term removes it. */
function RuleSection({
  rule,
  craft,
  onChange,
}: Readonly<{ rule: RuleDraft | null; craft: RuleCraft; onChange: (rule: RuleDraft | null) => void }>) {
  const relayId = useId();
  const matchId = useId();
  const complete = rule && toRule(rule);
  let folded = "None";
  if (rule) folded = complete ? ruleLabel(complete) : "No name text";
  return (
    <div role="group" aria-label="Matching rules">
      <Disclosure
        variant="inline"
        panelHeight="auto"
        defaultOpen={rule !== null}
        label={(open) => (
          <SectionLine>
            <FieldLabel as="span">Matching rules</FieldLabel>
            {!open && (
              <SectionSummary $sentence={Boolean(complete)}>
                <Text level="muted" size="xs">
                  {folded}
                </Text>
              </SectionSummary>
            )}
          </SectionLine>
        )}
      >
        <Stack gap="related">
          <RuleTerms
            rule={rule ?? EMPTY_RULE}
            craft={craft}
            onChange={(next) =>
              onChange(next.types.length === 0 && next.relay === null && next.nameMatch === null ? null : next)
            }
            ids={{ relayId, matchId }}
          />
          {rule && (
            <div style={{ width: "fit-content" }}>
              <Button type="button" onClick={() => onChange(null)}>
                Clear
              </Button>
            </div>
          )}
        </Stack>
      </Disclosure>
    </div>
  );
}

function matchesOf(rule: NetworkRule, craft: RuleCraft) {
  return (rule.relayAntenna !== undefined ? craft.listed : craft.known).filter((c) => craftMatchesRule(rule, c));
}

function countPrefix(rule: NetworkRule | null, craft: RuleCraft) {
  return craft.cutShort && rule?.relayAntenna !== undefined ? "at least " : "";
}

function matchCount(rule: NetworkRule, craft: RuleCraft) {
  return countPrefix(rule, craft) + craftCount(matchesOf(rule, craft).length);
}

function RuleTerms({
  rule,
  craft,
  onChange,
  ids: { relayId, matchId },
}: Readonly<{
  rule: RuleDraft;
  craft: RuleCraft;
  onChange: (rule: RuleDraft) => void;
  ids: { relayId: string; matchId: string };
}>) {
  const set = (change: Partial<RuleDraft>) => onChange({ ...rule, ...change });
  /* Each term is counted as it stands, so a half-filled name does not blank the other counts. */
  const asked = toRule({ ...rule, nameMatch: rule.nameText.trim() === "" ? null : rule.nameMatch });
  const counts = asked && countRuleMatches(asked, craft.known);
  const antennaCounts = asked && countRuleMatches(asked, craft.listed);
  const complete = toRule(rule);
  const matches = complete ? matchesOf(complete, craft) : [];
  const shown = matches.slice(0, MATCHES_SHOWN);
  const atLeast = countPrefix(asked, craft);
  return (
    <>
      <Stack gap="rows" role="group" aria-label="Craft types">
        <TermHead
          name="Craft types"
          count={rule.types.length === 0 ? "Any type but debris" : craftCount(counts?.vesselTypes ?? 0)}
        />
        <Cluster wrap gap="rows" justify="start">
          {RULE_TYPES.map((type) => (
            <FilterChip
              key={type}
              label={typeLabel(type)}
              selected={rule.types.includes(type)}
              onToggle={() =>
                set({
                  types: rule.types.includes(type)
                    ? rule.types.filter((t) => t !== type)
                    : [...rule.types, type],
                })
              }
            />
          ))}
        </Cluster>
      </Stack>
      <Field>
        <TermHead
          name={<FieldLabel htmlFor={relayId}>Relay antenna</FieldLabel>}
          count={rule.relay === null ? null : atLeast + craftCount(antennaCounts?.relayAntenna ?? 0)}
        />
        <Select
          id={relayId}
          value={rule.relay === null ? "" : String(rule.relay)}
          onChange={(e) => set({ relay: e.target.value === "" ? null : e.target.value === "true" })}
        >
          <option value="">Any</option>
          <option value="true">Has one</option>
          <option value="false">Has none</option>
        </Select>
      </Field>
      <Field>
        <TermHead
          name={<FieldLabel htmlFor={matchId}>Craft name</FieldLabel>}
          count={counts?.name === undefined ? null : craftCount(counts.name)}
        />
        <Select
          id={matchId}
          value={rule.nameMatch ?? ""}
          onChange={(e) =>
            set({ nameMatch: e.target.value === "" ? null : (e.target.value as NetworkNameMatch) })
          }
        >
          <option value="">Any name</option>
          {Object.entries(NAME_MATCH_LABELS).map(([match, label]) => (
            <option key={match} value={match}>
              {label}
            </option>
          ))}
        </Select>
        {rule.nameMatch !== null && (
          <TextField
            label="Name text"
            value={rule.nameText}
            maxLength={MAX_RULE_TEXT}
            onChange={(nameText) => set({ nameText })}
          />
        )}
      </Field>
      {asked || rule.nameMatch !== null ? (
        <Stack gap="rows" role="group" aria-label="Matches now">
          <TermHead
            name="Matches now"
            count={complete ? matchCount(complete, craft) : null}
          />
          {!complete && <Text level="muted">No name text</Text>}
          {shown.map((c) => (
            <Row key={c.persistentId} as="div">
              <Row.Name title={c.name}>{c.name}</Row.Name>
              <Tag label={typeLabel(c.vesselType)} />
            </Row>
          ))}
          {matches.length > shown.length && (
            <Text level="muted">and {matches.length - shown.length} more</Text>
          )}
        </Stack>
      ) : null}
    </>
  );
}

/* A term's name with how many craft it takes on its own. */
function TermHead({ name, count }: Readonly<{ name: ReactNode; count: string | null }>) {
  return (
    <Cluster justify="between">
      {typeof name === "string" ? <FieldLabel as="span">{name}</FieldLabel> : name}
      {count !== null && (
        <Text level="muted" size="xs">
          {count}
        </Text>
      )}
    </Cluster>
  );
}

const MATCHES_SHOWN = 8;

const craftCount = (n: number) => `${n} craft`;

function ChoiceRow({
  choice,
  checked,
  onChange,
}: Readonly<{ choice: MemberChoice; checked: boolean; onChange: (on: boolean) => void }>) {
  const id = useId();
  const other = choice.type !== "Relay" && choice.type !== "Ground station";
  return (
    <Row as="div">
      <Row.Name title={choice.name}>
        <MemberName htmlFor={id}>{choice.name}</MemberName>
      </Row.Name>
      {other && <Tag label={choice.type} />}
      {choice.silent && <Badge size="sm">No contact</Badge>}
      <Switch id={id} aria-label={choice.name} checked={checked} onChange={onChange} />
    </Row>
  );
}

/* As large as the text boxes above it, which ui-kit draws at 16px under a coarse pointer. */
/* The heading never wraps; the summary takes what is left, or the next line where that is too narrow for a sentence. */
const SectionLine = styled.span`
  display: flex;
  flex: 1;
  min-width: 0;
  flex-wrap: wrap;
  align-items: baseline;
  column-gap: var(--gap-related);

  > :first-child {
    white-space: nowrap;
  }
`;

const SectionSummary = styled.span<{ $sentence: boolean }>`
  flex: 1 1 ${({ $sentence }) => ($sentence ? "32ch" : "auto")};
  min-width: 0;
`;

const MemberName = styled.label`
  @media (pointer: coarse) {
    font-size: 16px;
  }
`;
