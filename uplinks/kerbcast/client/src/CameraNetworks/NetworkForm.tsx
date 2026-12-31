import {
  Badge,
  Button,
  ConfigForm,
  EmptyState,
  Field,
  FieldLabel,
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
import { useId, useMemo, useState } from "react";
import { styled } from "styled-components";
import {
  groupChoices,
  rebaseDraft,
  MAX_MEMBERS,
  MAX_NAME_LENGTH,
  type MemberChoice,
  type NetworkDraft,
  refusalLabel,
  type WatchedCraft,
} from "./model.js";

export interface NetworkFormProps {
  /** The network being edited, or null for a new one. When it changes, what the operator has edited is kept. */
  saved: NetworkDraft | null;
  /** Every place the command centre knows of that can be a member. */
  choices: readonly MemberChoice[];
  /** Every craft the command centre knows of, to be watched. */
  craft: readonly WatchedCraft[];
  /** One-way delay to where a change of target is sent, in seconds; null when nothing carries it. */
  targetDelaySeconds: number | null;
  /** Saves the draft; resolves with Kerbcast's code when it is refused, else null. */
  onSave: (draft: NetworkDraft) => Promise<string | null>;
  onCancel: () => void;
}

const BLANK: NetworkDraft = { name: "", watch: null, members: [] };

/**
 * The name, target and members of a camera network. Useful for the operator to
 * make a network or change one. Used by the camera feed's networks dialog.
 */
export function NetworkForm({
  saved,
  choices,
  craft,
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
    disabled: saving || chosen.size === 0 || chosen.size > MAX_MEMBERS,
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
const MemberName = styled.label`
  @media (pointer: coarse) {
    font-size: 16px;
  }
`;
