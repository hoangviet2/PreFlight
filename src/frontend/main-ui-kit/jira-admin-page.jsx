import React, { useEffect, useState } from 'react';
import ForgeReconciler, {
  Button,
  ButtonGroup,
  Heading,
  Label,
  Link,
  Modal,
  ModalBody,
  ModalFooter,
  ModalHeader,
  ModalTitle,
  ModalTransition,
  SectionMessage,
  Select,
  Spinner,
  Stack,
  Text,
} from '@forge/react';
import { invoke } from '@forge/bridge';

const KINDS = { issue: 'Issue', page: 'Page', rule: 'Rule' };
const itemLabel = (i) => `${KINDS[i.kind]} ${i.key ?? i.code}${i.note ? ` (${i.note})` : ''}`;

const Items = ({ title, items }) =>
  items?.length ? (
    <Stack space="space.050">
      <Text weight="bold">{title}</Text>
      {items.map((i) => (i.url ? <Link key={itemLabel(i)} href={i.url}>{itemLabel(i)}</Link> : <Text key={itemLabel(i)}>{itemLabel(i)}</Text>))}
    </Stack>
  ) : null;

const Result = ({ result, verb }) => (
  <Stack space="space.100">
    {!result.created?.length && !result.updated?.length && !result.skipped?.length && !result.failed?.length && (
      <SectionMessage title={verb === 'Removed' ? 'Nothing to remove' : 'Nothing to add'} />
    )}
    {result.confluence && (
      <SectionMessage appearance="warning" title="Confluence is not available">
        <Text>{`Pre-made draft rules were loaded because not every postmortem page could be created. Reason: ${result.confluence}`}</Text>
      </SectionMessage>
    )}
    <Items title={verb} items={result.created} />
    <Items title="Updated" items={result.updated} />
    <Items title="Already there (skipped)" items={result.skipped} />
    {result.failed?.length > 0 && (
      <SectionMessage appearance="warning" title="Some items failed">
        {result.failed.map((f) => (
          <Text key={f.item}>{`${f.item}: ${f.error}`}</Text>
        ))}
      </SectionMessage>
    )}
  </Stack>
);

const App = () => {
  const [state, setState] = useState({ loading: true });
  const [projectKey, setProjectKey] = useState();
  const [busy, setBusy] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [result, setResult] = useState();
  const [graph, setGraph] = useState();

  const loadProjects = async () => {
    setState({ loading: true });
    try {
      const res = await invoke('listProjects');
      setState(res.error ? res : { projects: res.projects });
      if (res.projects?.some((p) => p.key === 'PAY')) setProjectKey('PAY');
    } catch {
      setState({ error: 'Could not load projects.' });
    }
  };
  useEffect(() => {
    loadProjects();
    // Status errors are ignored so the rest of the page still works.
    invoke('getGraphStatus').then(setGraph, () => {});
  }, []);

  const run = async (name, verb) => {
    setConfirming(false);
    setBusy(true);
    setResult(undefined);
    try {
      const res = await invoke(name, { projectKey });
      setResult({ ...res, verb });
    } catch {
      setResult({ error: 'Something went wrong. Try again.' });
    }
    setBusy(false);
  };

  if (state.loading) return <Spinner label="Loading projects" />;
  if (state.forbidden) return <SectionMessage appearance="warning" title="Jira admins only" />;
  if (state.error)
    return (
      <SectionMessage appearance="error" title="Could not load projects">
        <Text>{state.error}</Text>
        <Button onClick={loadProjects}>Retry</Button>
      </SectionMessage>
    );
  if (!state.projects.length)
    return (
      <SectionMessage title="No projects yet">
        <Text>Create a Jira project first (for example PAY), then come back to load demo data.</Text>
      </SectionMessage>
    );

  const options = state.projects.map((p) => ({ label: `${p.name} (${p.key})`, value: p.key }));
  return (
    <Stack space="space.200">
      <Heading size="medium">Preflight demo data</Heading>
      {graph?.failure && (
        <SectionMessage appearance="warning">
          {graph.noConnection ? (
            <Text>
              Approved rules are not yet searchable in Rovo because Preflight has no Teamwork Graph connection on this site. A site admin needs to connect the
              "Preflight rules" connector: Atlassian Administration → Apps → your site → Connected apps → Preflight → View app details → Connections → Connect.
              Rules approved after that are published. Rules are still enforced from Preflight.
            </Text>
          ) : (
            <Text>{`Approved rules are not yet searchable in Rovo. Publishing to the Teamwork Graph failed: ${graph.failure.message}. Rules are still enforced from Preflight.`}</Text>
          )}
        </SectionMessage>
      )}
      <Text>Creates sample Jira issues and Confluence postmortem pages (label preflight-demo), plus pre-made draft rules if Confluence is unavailable, so you can try Preflight on an empty site.</Text>
      <Stack space="space.050">
        <Label labelFor="project">Project</Label>
        <Select
          inputId="project"
          options={options}
          value={options.find((o) => o.value === projectKey)}
          onChange={(o) => setProjectKey(o?.value)}
        />
      </Stack>
      <ButtonGroup>
        <Button appearance="primary" isDisabled={!projectKey || busy} onClick={() => run('loadDemoData', 'Created')}>
          Load demo data
        </Button>
        <Button appearance="danger" isDisabled={busy} onClick={() => setConfirming(true)}>
          Remove demo data
        </Button>
      </ButtonGroup>
      {busy && <Spinner label="Working" />}
      {result?.error && (
        <SectionMessage appearance="error" title="Could not finish">
          <Text>{result.error}</Text>
        </SectionMessage>
      )}
      {result && !result.error && <Result result={result} verb={result.verb} />}
      <Heading size="medium">Use Preflight in AI coding tools</Heading>
      <SectionMessage title="Turn on Preflight tools for external AI assistants">
        <Text>External access to Preflight&apos;s tools is off by default and set per site.</Text>
        <Text>A site admin goes to Atlassian Administration → Apps → Sites → your site → Connected apps → Preflight → turn on the tools.</Text>
        <Text>Rovo agents can use the rules without this step.</Text>
      </SectionMessage>
      <ModalTransition>
        {confirming && (
          <Modal onClose={() => setConfirming(false)}>
            <ModalHeader>
              <ModalTitle appearance="danger">Remove demo data?</ModalTitle>
            </ModalHeader>
            <ModalBody>
              <Text>This deletes every issue labeled preflight-demo, the seeded Confluence postmortem pages, and every demo rule. It cannot be undone.</Text>
            </ModalBody>
            <ModalFooter>
              <Button appearance="subtle" onClick={() => setConfirming(false)}>Cancel</Button>
              <Button appearance="danger" onClick={() => run('removeDemoData', 'Removed')}>Remove</Button>
            </ModalFooter>
          </Modal>
        )}
      </ModalTransition>
    </Stack>
  );
};

ForgeReconciler.render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
