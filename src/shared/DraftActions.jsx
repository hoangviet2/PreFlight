import React, { useState } from 'react';
import { Button, ButtonGroup, ErrorMessage, Label, Select, Stack, TextArea } from '@forge/react';
import { invoke } from '@forge/bridge';

const ACTIONS = [
  { label: 'Warn', value: 'warn' },
  { label: 'Block', value: 'block' },
];

const lines = (s) => (s ?? '').split('\n').map((l) => l.trim()).filter(Boolean);
export const checkPayload = (f) => ({
  paths: lines(f.paths),
  mustContain: lines(f.mustContain),
  mustNotContain: lines(f.mustNotContain),
  action: f.action,
});
// "paths[1]" -> "paths", so each error lands next to its field.
export const errorsByField = (errors = []) =>
  errors.reduce((acc, e) => ({ ...acc, [e.field.split('[')[0]]: [...(acc[e.field.split('[')[0]] ?? []), e.message] }), {});

export const FieldErrors = ({ messages }) => (messages ?? []).map((m) => <ErrorMessage key={m}>{m}</ErrorMessage>);

export const Area = ({ name, label, form, setForm, errors, hint }) => (
  <Stack space="space.050">
    <Label labelFor={name}>{label}</Label>
    <TextArea id={name} value={form[name] ?? ''} placeholder={hint} onChange={(e) => setForm({ ...form, [name]: e.target.value })} />
    <FieldErrors messages={errors[name]} />
  </Stack>
);

export const CheckFields = (props) => (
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

// Approve, reject or edit the check of a draft; the global page and the issue panel both use it.
export const DraftActions = ({ rule, onChanged }) => {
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
    let res;
    try {
      res = await invoke(name, { id: rule.id, ...payload });
    } catch {
      res = { error: 'Could not update the rule.' };
    }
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
