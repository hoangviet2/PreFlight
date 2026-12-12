import React, { useEffect, useState } from 'react';
import ForgeReconciler, { Inline, Lozenge, SectionMessage, Spinner, Stack, Text } from '@forge/react';
import { invoke } from '@forge/bridge';
import { RuleCard } from '../../../src/shared/RuleCard.jsx';

const MERGE_CHECK_HINT = 'Turn on the Preflight merge check to flag merges with failing rules; it blocks them when marked Required (Bitbucket Premium). Steps are on the Preflight settings page under Workspace settings.';

const OUTCOME = { PASS: 'success', FAIL: 'removed', WARN: 'moved', ERROR: 'default' };
// Display text only; the resolver values stay uppercase.
const OUTCOME_LABEL = { PASS: 'Pass', FAIL: 'Fail', WARN: 'Warn', ERROR: 'Error' };

const App = () => {
  const [data, setData] = useState(null);
  useEffect(() => {
    invoke('getPrChecks')
      .then(setData)
      .catch(() => setData({ status: 'error', message: 'Preflight could not check this PR right now. Try again in a moment.' }));
  }, []);

  if (!data) return <Spinner label="Checking Preflight rules" />;
  if (data.status === 'error' || data.status === 'too_large') {
    return (
      <SectionMessage appearance={data.status === 'error' ? 'error' : 'warning'}>
        <Text>{data.message}</Text>
      </SectionMessage>
    );
  }
  const stale = data.message && (
    <SectionMessage appearance="warning">
      <Text>{data.message}</Text>
    </SectionMessage>
  );
  if (data.status === 'empty') {
    return (
      <Stack space="space.100">
        {stale}
        <Text>No Preflight rules apply to the files in this PR.</Text>
        <Text>{MERGE_CHECK_HINT}</Text>
      </Stack>
    );
  }
  return (
    <Stack space="space.200">
      <Text weight="bold">{data.summary}</Text>
      {stale}
      {data.rules.map(({ rule, outcome, reasons }) => (
        <RuleCard key={rule.code ?? rule.id} rule={rule}>
          <Inline space="space.100" alignBlock="start" shouldWrap>
            <Lozenge appearance={OUTCOME[outcome]} isBold>{OUTCOME_LABEL[outcome] ?? outcome}</Lozenge>
            <Stack space="space.050">
              {reasons.map((r, i) => (
                <Text key={i}>{r}</Text>
              ))}
            </Stack>
          </Inline>
        </RuleCard>
      ))}
      <Text>{MERGE_CHECK_HINT}</Text>
    </Stack>
  );
};

ForgeReconciler.render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
