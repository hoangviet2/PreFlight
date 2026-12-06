import React, { useEffect, useState } from 'react';
import ForgeReconciler, {
  Button,
  ButtonGroup,
  Checkbox,
  ErrorMessage,
  Heading,
  Inline,
  Label,
  SectionMessage,
  Select,
  Spinner,
  Stack,
  Text,
  TextArea,
  Textfield,
  UserPicker,
  useProductContext,
} from '@forge/react';
import { invoke } from '@forge/bridge';
import { RuleCard } from '../../shared/RuleCard';

const FILTERS = [
  { label: 'All', value: undefined },
  { label: 'Draft', value: 'draft' },
  { label: 'Approved', value: 'approved' },
  { label: 'Rejected', value: 'rejected' },
];
const ACTIONS = [
  { label: 'Warn', value: 'warn' },
  { label: 'Block', value: 'block' },
];

const lines = (s) => (s ?? '').split('\n').map((l) => l.trim()).filter(Boolean);
const checkPayload = (f) => ({
  paths: lines(f.paths),
  mustContain: lines(f.mustContain),
  mustNotContain: lines(f.mustNotContain),
  action: f.action,
});
// "paths[1]" -> "paths", so each error lands next to its field.
const errorsByField = (errors = []) =>
  errors.reduce((acc, e) => ({ ...acc, [e.field.split('[')[0]]: [...(acc[e.field.split('[')[0]] ?? []), e.message] }), {});

const FieldErrors = ({ messages }) => (messages ?? []).map((m) => <ErrorMessage key={m}>{m}</ErrorMessage>);

const Area = ({ name, label, form, setForm, errors, hint }) => (
  <Stack space="space.050">
    <Label labelFor={name}>{label}</Label>
    <TextArea id={name} value={form[name] ?? ''} placeholder={hint} onChange={(e) => setForm({ ...form, [name]: e.target.value })} />
    <FieldErrors messages={errors[name]} />
  </Stack>
);

const CheckFields = (props) => (
  <>
    <Area {...props} name="paths" label="Targets (one glob per line)" hint="src/payments/**" />
    <Area {...props} name="mustContain" label="Must contain (one regex per line)" />
    <Area {...props} name="mustNotContain" label="Must not contain (one regex per line)" />
    <Stack space="space.050">
      <Label labelFor="action">Action</Label>
      <Select
        inputId="action"
        options={ACTIONS}
        value={ACTIONS.find((a) => a.value === props.form.action) ?? null}
        onChange={(o) => props.setForm({ ...props.form, action: o?.value })}
      />
      <FieldErrors messages={props.errors.action} />
    </Stack>
  </>
);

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

const DraftActions = ({ rule, onChanged }) => {
  const c = rule.check ?? {};
  const [editing, setEditing] = useState(false);
  const [form, setForm] = useState({
    paths: (c.files ?? []).join('\n'),
    mustContain: (c.must_contain ?? []).join('\n'),
    mustNotContain: (c.must_not_contain ?? []).join('\n'),
    action: c.action,
  });
  const [errors, setErrors] = useState({});
  const [busy, setBusy] = useState(false);
  const run = async (name, payload) => {
    setBusy(true);
    const res = await invoke(name, { id: rule.id, ...payload });
    setBusy(false);
    if (res.errors) return setErrors(errorsByField(res.errors));
    if (res.error) return setErrors({ form: [res.error] });
    setEditing(false);
    onChanged();
  };
  return (
    <Stack space="space.100">
      {editing && <CheckFields form={form} setForm={setForm} errors={errors} />}
      <FieldErrors messages={errors.form} />
      <ButtonGroup>
        {editing ? (
          <>
            <Button appearance="primary" isDisabled={busy} onClick={() => run('updateCheck', checkPayload(form))}>Save check</Button>
            <Button onClick={() => setEditing(false)}>Cancel</Button>
          </>
        ) : (
          <>
            <Button appearance="primary" isDisabled={busy} onClick={() => run('approveRule')}>Approve</Button>
            <Button appearance="danger" isDisabled={busy} onClick={() => run('rejectRule')}>Reject</Button>
            <Button onClick={() => setEditing(true)}>Edit check</Button>
          </>
        )}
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
  const [selected, setSelected] = useState([]);
  const [batch, setBatch] = useState({});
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

  const drafts = (state.rules ?? []).filter((r) => r.status === 'draft');
  const name = (id) => {
    const r = state.rules?.find((x) => x.id === id);
    return r ? `${r.code} ${r.title}` : id;
  };
  const toggle = (id) => setSelected(selected.includes(id) ? selected.filter((x) => x !== id) : [...selected, id]);
  const runBatch = async (resolver, verb) => {
    setBatch({ busy: resolver });
    let res;
    try {
      res = await invoke(resolver, { ids: selected });
    } catch {
      res = { error: 'Could not reach Preflight. Try again.' };
    }
    setSelected([]);
    setBatch({ res, verb });
    load();
  };

  let batchMessage = null;
  const { res, verb } = batch;
  if (res?.error)
    batchMessage = (
      <SectionMessage appearance="error" title={`Could not ${verb.toLowerCase()} the selected rules`}>
        <Text>{res.error}</Text>
      </SectionMessage>
    );
  else if (res && !res.failed.length)
    batchMessage = <SectionMessage appearance="success" title={`${verb} ${res.succeeded.length} rules`} />;
  else if (res)
    batchMessage = (
      <SectionMessage appearance="warning" title={`${verb} ${res.succeeded.length}, ${res.failed.length} failed`}>
        {res.failed.map((f) => (
          <Text key={f.id}>{`${name(f.id)}: ${f.error}`}</Text>
        ))}
      </SectionMessage>
    );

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
        {drafts.length > 0 && (
          <Checkbox
            label="Select all drafts"
            isChecked={drafts.every((r) => selected.includes(r.id))}
            onChange={(e) => setSelected(e.target.checked ? drafts.map((r) => r.id) : [])}
          />
        )}
        {selected.length > 0 && (
          <Inline space="space.100" alignBlock="center" shouldWrap>
            <Text weight="bold">{`${selected.length} selected`}</Text>
            <Button appearance="primary" isDisabled={!!batch.busy} isLoading={batch.busy === 'approveRules'} onClick={() => runBatch('approveRules', 'Approved')}>
              Approve selected
            </Button>
            <Button appearance="danger" isDisabled={!!batch.busy} isLoading={batch.busy === 'rejectRules'} onClick={() => runBatch('rejectRules', 'Rejected')}>
              Reject selected
            </Button>
          </Inline>
        )}
        {state.rules.map((r) => (
          <RuleCard key={r.id} rule={r}>
            {r.status === 'draft' && <Checkbox label={`Select ${r.code} ${r.title}`} isChecked={selected.includes(r.id)} onChange={() => toggle(r.id)} />}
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
      {batchMessage}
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
