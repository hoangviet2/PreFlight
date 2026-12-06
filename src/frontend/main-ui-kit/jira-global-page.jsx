import React, { useEffect, useState } from 'react';
import ForgeReconciler, {
  Button,
  ButtonGroup,
  Heading,
  Inline,
  Label,
  SectionMessage,
  Spinner,
  Stack,
  Text,
  Textfield,
  UserPicker,
  useProductContext,
} from '@forge/react';
import { invoke } from '@forge/bridge';
import { RuleCard } from '../../shared/RuleCard';
import { Area, CheckFields, DraftActions, FieldErrors, checkPayload, errorsByField } from '../../shared/DraftActions';

const FILTERS = [
  { label: 'All', value: undefined },
  { label: 'Draft', value: 'draft' },
  { label: 'Approved', value: 'approved' },
  { label: 'Rejected', value: 'rejected' },
  { label: 'Stale', value: 'stale' },
];

const NewRuleForm = ({ onSaved, onCancel }) => {
  const [form, setForm] = useState({ action: 'warn' });
  const [errors, setErrors] = useState({});
  const [saving, setSaving] = useState(false);
  const accountId = useProductContext()?.accountId;
  const save = async () => {
    setSaving(true);
    const res = await invoke('createRule', { title: form.title, why: form.why, ownerAccount: form.ownerAccount, ...checkPayload(form) });
    setSaving(false);
    if (res.errors) return setErrors(errorsByField(res.errors));
    if (res.error) return setErrors({ form: [res.error] });
    onSaved();
  };
  return (
    <Stack space="space.150">
      <Heading size="medium">New rule</Heading>
      <Stack space="space.050">
        <Label labelFor="title">Title</Label>
        <Textfield id="title" value={form.title ?? ''} onChange={(e) => setForm({ ...form, title: e.target.value })} />
        <FieldErrors messages={errors.title} />
      </Stack>
      <Area name="why" label="Why" form={form} setForm={setForm} errors={errors} />
      <CheckFields form={form} setForm={setForm} errors={errors} />
      {/* Mounted once the context loads so defaultValue shows the creator; unpicked, the resolver uses the caller. */}
      {accountId && (
        <UserPicker name="owner" label="Owner" defaultValue={accountId} onChange={(u) => setForm({ ...form, ownerAccount: u?.id })} />
      )}
      <FieldErrors messages={errors.form} />
      <ButtonGroup>
        <Button appearance="primary" onClick={save} isDisabled={saving}>Save draft</Button>
        <Button onClick={onCancel}>Cancel</Button>
      </ButtonGroup>
    </Stack>
  );
};

const OwnerControl = ({ rule, onChanged }) => {
  const [owner, setOwner] = useState(rule.ownerAccount);
  const [error, setError] = useState();
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    const res = await invoke('setOwner', { id: rule.id, ownerAccount: owner });
    setBusy(false);
    if (res.error) return setError(res.error);
    setError(undefined);
    onChanged();
  };
  return (
    <Stack space="space.050">
      <UserPicker name={`owner-${rule.id}`} label="Change owner" defaultValue={rule.ownerAccount ?? undefined} onChange={(u) => setOwner(u?.id)} />
      <FieldErrors messages={error && [error]} />
      <Button isDisabled={busy || !owner || owner === rule.ownerAccount} onClick={save}>Save owner</Button>
    </Stack>
  );
};

// Hidden for non-admins: the resolver answers { forbidden }, and the section renders nothing.
const BridgeSettings = () => {
  const [state, setState] = useState({ loading: true });
  const load = async (name = 'getBridgeSettings') => {
    setState({ loading: true });
    try {
      const res = await invoke(name);
      setState(res.forbidden ? { hidden: true } : res.error ? { error: res.error } : res);
    } catch {
      setState({ error: 'Could not load the Bitbucket connection.' });
    }
  };
  useEffect(() => {
    load();
  }, []);

  if (state.hidden) return null;
  let body;
  if (state.loading) body = <Spinner label="Loading Bitbucket connection" />;
  else if (state.error)
    body = (
      <SectionMessage appearance="error" title="Could not load the Bitbucket connection">
        <Text>{state.error}</Text>
        <Button onClick={() => load()}>Retry</Button>
      </SectionMessage>
    );
  else if (!state.url || !state.secret)
    body = <SectionMessage title="No connection details yet" />;
  else
    body = (
      <Stack space="space.100">
        <Text>Paste these into Workspace settings &gt; Preflight settings in Bitbucket.</Text>
        <Text weight="bold">Web trigger URL</Text>
        <Text>{state.url}</Text>
        <Text weight="bold">Secret</Text>
        <Text>{state.secret}</Text>
        <Text>Regenerating disconnects Bitbucket until you paste the new secret there.</Text>
        <Button appearance="warning" onClick={() => load('regenerateBridgeSecret')}>Regenerate secret</Button>
      </Stack>
    );
  return (
    <Stack space="space.100">
      <Heading size="medium">Bitbucket connection</Heading>
      {body}
    </Stack>
  );
};

const App = () => {
  const [filter, setFilter] = useState(undefined);
  const [state, setState] = useState({ loading: true });
  const [creating, setCreating] = useState(false);
  const accountId = useProductContext()?.accountId;

  const load = async () => {
    setState({ loading: true });
    try {
      const res = await invoke('listRules', { status: filter });
      setState(res.error ? { error: res.error } : { rules: res.rules, isAdmin: res.isAdmin });
    } catch {
      setState({ error: 'Could not load rules.' });
    }
  };
  useEffect(() => {
    load();
  }, [filter]);

  if (creating) return <NewRuleForm onSaved={() => { setCreating(false); load(); }} onCancel={() => setCreating(false)} />;

  let body;
  if (state.loading) body = <Spinner label="Loading rules" />;
  else if (state.error)
    body = (
      <SectionMessage appearance="error" title="Could not load rules">
        <Text>{state.error}</Text>
        <Button onClick={load}>Retry</Button>
      </SectionMessage>
    );
  else if (!state.rules.length)
    body = (
      <SectionMessage title="No rules yet">
        <Text>Turn a lesson into a check.</Text>
        <Button appearance="primary" onClick={() => setCreating(true)}>New rule</Button>
      </SectionMessage>
    );
  else
    body = (
      <Stack space="space.200">
        {state.rules.map((r) => (
          <RuleCard key={r.id} rule={r}>
            {r.status === 'draft' && <DraftActions rule={r} onChanged={load} />}
            {(state.isAdmin || (accountId && r.ownerAccount === accountId)) && <OwnerControl rule={r} onChanged={load} />}
          </RuleCard>
        ))}
      </Stack>
    );

  return (
    <Stack space="space.200">
      <Inline spread="space-between" shouldWrap>
        <ButtonGroup>
          {FILTERS.map((f) => (
            <Button key={f.label} appearance={f.value === filter ? 'primary' : 'default'} onClick={() => setFilter(f.value)}>
              {f.label}
            </Button>
          ))}
        </ButtonGroup>
        <Button appearance="primary" onClick={() => setCreating(true)}>New rule</Button>
      </Inline>
      <SectionMessage appearance="information" title="Draft rules from lessons with Rovo">
        <Text>The Preflight Rovo agent drafts rules from Jira incidents and reopened bugs. It needs Rovo enabled on this site.</Text>
      </SectionMessage>
      {body}
      <BridgeSettings />
    </Stack>
  );
};

ForgeReconciler.render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
