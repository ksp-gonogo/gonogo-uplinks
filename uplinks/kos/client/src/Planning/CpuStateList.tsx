import { Badge, Card, Cluster, Inline, Stack, Tag, Text } from "@ksp-gonogo/ui-kit";
import { styled } from "styled-components";
import type { CpuState } from "./cpuStates.js";

/** One row a CPU: its name tag, the file it was given to run and what that script is doing. A CPU that has run nothing shows its name alone. */
export function CpuStateList({ cpus, states }: { cpus: readonly string[]; states: ReadonlyMap<string, CpuState> }) {
  return (
    <Rows>
      {cpus.map((cpu, i) => {
        const at = states.get(cpu);
        return (
          // biome-ignore lint/suspicious/noArrayIndexKey: two CPUs may share a name tag, or have none
          <li key={`${cpu}-${i}`}>
            <Card>
              <Stack gap="related-dense">
                <Cluster wrap gap="related-compact">
                  <Inline gap="related-compact">
                    <span>{cpu || "No name tag"}</span>
                    {at ? <Tag label={at.file} name /> : null}
                  </Inline>
                  {at ? (
                    <Cluster justify="end" style={{ marginLeft: "auto" }}>
                      <Badge size="sm" tone={at.state === "Error" ? "nogo" : "neutral"}>
                        {at.state}
                      </Badge>
                    </Cluster>
                  ) : null}
                </Cluster>
                {[at?.detail, at?.message].map((line) =>
                  line ? (
                    <Text key={line} size="xs" level="muted">
                      {line}
                    </Text>
                  ) : null,
                )}
              </Stack>
            </Card>
          </li>
        );
      })}
    </Rows>
  );
}

const Rows = styled.ul`
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 4px;
`;
