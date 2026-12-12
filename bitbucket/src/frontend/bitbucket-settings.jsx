import React, { useEffect, useState } from 'react';
import ForgeReconciler, { Button, ErrorMessage, Heading, Label, SectionMessage, Spinner, Stack, Text, Textfield } from '@forge/react';
import { invoke } from '@forge/bridge';

const App = () => {
  const [state, setState] = useState({ loading: true });
  const [form, setForm] = useState({ url: '', secret: '' });
  const [saveError, setSaveError] = useState(null);
  const [saving, setSaving] = useState(false);

  const load = async () => {
    setState({ loading: true });
    try {
      const res = await invoke('getSettings');
      setState(res.error ? { error: res.error } : res);
    } catch {
      setState({ error: 'Could not load settings.' });
    }
  };
  useEffect(() => {
    load();
  }, []);

  const save = async () => {
    setSaving(true);
    setSaveError(null);
    try {
      const res = await invoke('saveSettings', form);
      if (res.error) setSaveError(res.error);
      else {
        setState(res);
        setForm({ url: '', secret: '' });
      }
    } catch {
      setSaveError('Could not save settings.');
    }
    setSaving(false);
  };

  if (state.loading) return <Spinner label="Loading Preflight settings" />;
  if (state.error)
    return (
      <SectionMessage appearance="error" title="Could not load settings">
        <Text>{state.error}</Text>
        <Button onClick={load}>Retry</Button>
      </SectionMessage>
    );
  const connected = state.url && state.secretSet;
  return (
    <Stack space="space.200">
      <Heading size="medium">Connect to Jira</Heading>
      {connected ? (
        <SectionMessage appearance="confirmation" title="Connected">
          <Text>URL: {state.url}</Text>
          <Text>Secret set</Text>
        </SectionMessage>
      ) : (
        <SectionMessage title="Not connected">
          <Text>Copy the URL and secret from the Bitbucket connection section on the Preflight rules page in Jira, then paste them here.</Text>
        </SectionMessage>
      )}
      <Stack space="space.050">
        <Label labelFor="url">Web trigger URL</Label>
        <Textfield id="url" value={form.url} onChange={(e) => setForm({ ...form, url: e.target.value })} />
      </Stack>
      <Stack space="space.050">
        <Label labelFor="secret">Secret</Label>
        <Textfield id="secret" type="password" value={form.secret} onChange={(e) => setForm({ ...form, secret: e.target.value })} />
      </Stack>
      {saveError && <ErrorMessage>{saveError}</ErrorMessage>}
      <Button appearance="primary" onClick={save} isDisabled={saving}>{connected ? 'Replace connection' : 'Save'}</Button>
      <Heading size="medium">Turn on the merge check</Heading>
      <SectionMessage title="Enable Preflight rules in Bitbucket">
        <Text>1. A workspace admin opens Workspace settings → Custom merge checks and enables them.</Text>
        <Text>2. In each repo, open Repository settings → Merge checks.</Text>
        <Text>3. Enable "Preflight rules" for the target branch (for example main).</Text>
        <Text>4. Tick Required for the check where available (Bitbucket Premium).</Text>
        <Text>The check then flags the merge on every plan when a blocking rule fails, unless that rule's owner approved the PR. It blocks the merge only when marked Required (Premium).</Text>
      </SectionMessage>
    </Stack>
  );
};

ForgeReconciler.render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
