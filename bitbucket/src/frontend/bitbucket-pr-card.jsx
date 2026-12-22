import React, { useEffect, useState } from 'react';
import ForgeReconciler, { SectionMessage, Spinner, Stack, Text } from '@forge/react';
import { invoke } from '@forge/bridge';
import { RuleCard } from '../../../src/shared/RuleCard.jsx';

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
      </Stack>
    );
  }
  return (
    <Stack space="space.200">
      <Text weight="bold">{data.summary}</Text>
      {stale}
      {data.rules.map(({ rule, outcome, reasons }) => (
        <RuleCard key={rule.code ?? rule.id} rule={rule} outcome={outcome} reasons={reasons} />
      ))}
    </Stack>
  );
};

ForgeReconciler.render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
