import React, { useEffect, useState } from 'react';
import ForgeReconciler, { Button, SectionMessage, Spinner, Stack, Text } from '@forge/react';
import { invoke } from '@forge/bridge';
import { RuleCard } from '../../shared/RuleCard';
import { DraftActions } from '../../shared/DraftActions';

const App = () => {
  const [state, setState] = useState({ loading: true });

  const load = async () => {
    setState({ loading: true });
    try {
      const res = await invoke('listDraftRules');
      setState(res.error ? { error: res.error } : { rules: res.rules });
    } catch {
      setState({ error: 'Could not load draft rules.' });
    }
  };
  useEffect(() => {
    load();
  }, []);

  if (state.loading) return <Spinner label="Loading draft rules" />;
  if (state.error)
    return (
      <SectionMessage appearance="error" title="Could not load draft rules">
        <Text>{state.error}</Text>
        <Button onClick={load}>Retry</Button>
      </SectionMessage>
    );
  if (!state.rules.length) return <SectionMessage title="No draft rules from this issue." />;
  return (
    <Stack space="space.200">
      {state.rules.map((r) => (
        <RuleCard key={r.id} rule={r}>
          <DraftActions rule={r} onChanged={load} />
        </RuleCard>
      ))}
    </Stack>
  );
};

ForgeReconciler.render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
