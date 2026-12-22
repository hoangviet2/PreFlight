import React, { useEffect, useState } from 'react';
import ForgeReconciler, {
  Button,
  ButtonGroup,
  Checkbox,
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
    <Stack space="space.100">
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

const RetireButton = ({ rule, onChanged }) => {
  const [error, setError] = useState();
  const [busy, setBusy] = useState(false);
  const retire = async () => {
    setBusy(true);
    const res = await invoke('retireRule', { id: rule.id });
    setBusy(false);
    if (res.error) return setError(res.error);
    setError(undefined);
    onChanged();
  };
  return (
    <Stack space="space.050">
      <Button appearance="warning" isDisabled={busy} isLoading={busy} onClick={retire}>Retire</Button>
      <FieldErrors messages={error && [error]} />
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

const NearMissHeadline = ({ state }) => {
  if (state.loading) return <Spinner label="Loading near misses" />;
  if (state.error)
    return (
      <SectionMessage appearance="error" title="Could not load near misses">
        <Text>{state.error}</Text>
      </SectionMessage>
    );
  if (!state.total) return <Text>No near misses in the last 30 days yet.</Text>;
  return (
    <Stack space="space.050">
      <Heading size="medium">{`${state.total} near miss${state.total === 1 ? '' : 'es'} in the last 30 days`}</Heading>
      <Text>{`${state.human} human (fixed before merge) · ${state.ai} AI (reported)`}</Text>
    </Stack>
  );
};

const App = () => {
  const [filter, setFilter] = useState(undefined);
  const [state, setState] = useState({ loading: true });
  const [creating, setCreating] = useState(false);
  const [selected, setSelected] = useState([]);
  const [batch, setBatch] = useState({});
  const [related, setRelated] = useState({});
  const [nearMisses, setNearMisses] = useState({ loading: true });
  const accountId = useProductContext()?.accountId;

  useEffect(() => {
    invoke('getNearMisses').then(
      (res) => setNearMisses(res.error ? { error: res.error } : res),
      () => setNearMisses({ error: 'Could not load near misses.' }),
    );
  }, []);

  const load = async () => {
    setState({ loading: true });
    try {
      const res = await invoke('listRules', { status: filter });
      setState(res.error ? { error: res.error } : { rules: res.rules, isAdmin: res.isAdmin, bitbucketConnected: res.bitbucketConnected });
      // Keep only ids that are still visible drafts, so the bar never acts on hidden rules.
      if (!res.error) setSelected((sel) => sel.filter((id) => res.rules.some((r) => r.id === id && r.status === 'draft')));
      // Not awaited: cards render now, related work fills in later or never.
      if (!res.error) invoke('getRelatedWork', { ruleIds: res.rules.map((r) => r.id) }).then((r) => setRelated(r?.related ?? {}), () => {});
    } catch {
      setState({ error: 'Could not load rules.' });
    }
  };
  useEffect(() => {
    setSelected([]);
    setBatch({});
    load();
  }, [filter]);

  const drafts = (state.rules ?? []).filter((r) => r.status === 'draft');
  const name = (id) => {
    const r = state.rules?.find((x) => x.id === id);
    return r ? `${r.code} ${r.title}` : id;
  };
  const toggle = (id) => setSelected(selected.includes(id) ? selected.filter((x) => x !== id) : [...selected, id]);
  const runBatch = async (resolver, verb, action) => {
    setBatch({ busy: resolver });
    let res;
    try {
      res = await invoke(resolver, { ids: selected });
    } catch {
      res = { error: 'Could not reach Preflight. Try again.' };
    }
    setSelected([]);
    setBatch({ res, verb, action });
    load();
  };

  let batchMessage = null;
  const { res, verb, action } = batch;
  const count = (n) => `${n} rule${n === 1 ? '' : 's'}`;
  if (res?.error)
    batchMessage = (
      <SectionMessage appearance="error" title={`Could not ${action} the selected rules`}>
        <Text>{res.error}</Text>
      </SectionMessage>
    );
  else if (res && !res.failed.length)
    batchMessage = <SectionMessage appearance="success" title={`${verb} ${count(res.succeeded.length)}`} />;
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
            isDisabled={!!batch.busy}
            onChange={(e) => setSelected(e.target.checked ? drafts.map((r) => r.id) : [])}
          />
        )}
        {selected.length > 0 && (
          <Inline space="space.100" alignBlock="center" shouldWrap>
            <Text weight="bold">{`${selected.length} selected`}</Text>
            <Button appearance="primary" isDisabled={!!batch.busy} isLoading={batch.busy === 'approveRules'} onClick={() => runBatch('approveRules', 'Approved', 'approve')}>
              Approve selected
            </Button>
            <Button appearance="danger" isDisabled={!!batch.busy} isLoading={batch.busy === 'rejectRules'} onClick={() => runBatch('rejectRules', 'Rejected', 'reject')}>
              Reject selected
            </Button>
          </Inline>
        )}
        {state.rules.map((r) => (
          <RuleCard key={r.id} rule={r} related={related[r.id]} nearMisses={nearMisses.byRule ? (nearMisses.byRule[r.id] ?? 0) : null}>
            {r.status === 'draft' && <Checkbox label="Select" aria-labelledby={`rule-${r.id}`} isChecked={selected.includes(r.id)} isDisabled={!!batch.busy} onChange={() => toggle(r.id)} />}
            {r.status === 'draft' && <DraftActions rule={r} onChanged={load} />}
            {r.status === 'approved' && (state.isAdmin || (accountId && r.ownerAccount === accountId)) && <RetireButton rule={r} onChanged={load} />}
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
      {state.bitbucketConnected === false && (
        <SectionMessage appearance="warning" title="Connect Bitbucket to enforce checks">
          <Text>Rules can still be drafted and approved. A Jira admin connects Bitbucket from the Bitbucket connection section on this page. Already connected? This message clears after you open a pull request with the Preflight card.</Text>
        </SectionMessage>
      )}
      <NearMissHeadline state={nearMisses} />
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
