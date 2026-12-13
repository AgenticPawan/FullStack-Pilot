---
name: react-forms
description: Reviews React forms for manual state management, absent Zod schema validation, missing field-level errors, double-submit risk, and no server error mapping.
when_to_use: form, React Hook Form, Zod, validation, field error, submit, loading state, server validation, form reset
applies_to: react>=18
---

<!-- Version index: RFM-001..RFM-006 -->

## Standard IDs

| ID | Severity | What it checks |
|----|----------|----------------|
| RFM-001 | P2 | Form state managed with many useState calls instead of React Hook Form |
| RFM-002 | P1 | Client-side validation absent or not schema-driven |
| RFM-003 | P1 | Field-level validation errors not displayed adjacent to the field |
| RFM-004 | P2 | Submit button not disabled during submission (double-submit possible) |
| RFM-005 | P2 | Server-side validation errors not mapped back to individual fields |
| RFM-006 | P2 | Form not reset after successful submission |

## Check A — manual form state (RFM-001)

### Detection
Grep for components with 3+ `useState` calls for form field values. If the values change together and are submitted together, React Hook Form reduces boilerplate and improves performance.

### BAD — one useState per field
```tsx
function ContactForm() {
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [message, setMessage] = useState('');
  const [loading, setLoading] = useState(false);
  // submit handler manually assembles { name, email, message }
}
```

### GOOD — React Hook Form with Zod resolver
```tsx
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';

const schema = z.object({
  name: z.string().min(1, 'Name is required'),
  email: z.string().email('Invalid email'),
  message: z.string().min(10, 'Message must be at least 10 characters'),
});
type FormData = z.infer<typeof schema>;

function ContactForm() {
  const { register, handleSubmit, formState: { errors, isSubmitting } } = useForm<FormData>({
    resolver: zodResolver(schema),
  });
  const onSubmit = async (data: FormData) => sendMessage(data);
  return <form onSubmit={handleSubmit(onSubmit)}>{/* fields */}</form>;
}
```

## Check B — absent client-side validation (RFM-002)

### Detection
Grep for `<form onSubmit=` without a schema validator (Zod / Yup / Valibot). Also check for validation logic duplicated inline in the submit handler instead of a schema.

### BAD — no validation; server receives invalid data
```tsx
const onSubmit = async (e: React.FormEvent) => {
  e.preventDefault();
  await saveProfile({ email }); // no format check; server rejects with 422
};
```

### GOOD — Zod schema validates before submit
```tsx
const schema = z.object({ email: z.string().email() });
const { register, handleSubmit, formState: { errors } } = useForm({ resolver: zodResolver(schema) });
const onSubmit = handleSubmit(async (data) => saveProfile(data)); // only called when valid
```

## Check C — errors not shown adjacent to field (RFM-003)

### Detection
Grep for `formState.errors` usage. Check whether each error message is rendered immediately below or beside its field with `aria-describedby` linking the input to the error.

### BAD — single generic error at the top
```tsx
{Object.keys(errors).length > 0 && <div role="alert">Please fix form errors.</div>}
<input {...register('email')} />
```

### GOOD — field-level error with aria-describedby
```tsx
<div>
  <label htmlFor="email">Email</label>
  <input
    id="email"
    {...register('email')}
    aria-invalid={!!errors.email}
    aria-describedby={errors.email ? 'email-error' : undefined}
  />
  {errors.email && (
    <p id="email-error" role="alert" className="field-error">
      {errors.email.message}
    </p>
  )}
</div>
```

## Check D — submit button not disabled during inflight (RFM-004)

### Detection
Grep for the form submit button. Check if it uses `disabled={isSubmitting}` from React Hook Form or equivalent.

### BAD — button active during submission (double-submit risk)
```tsx
<button type="submit">Save</button>
```

### GOOD — button disabled while form is submitting
```tsx
<button type="submit" disabled={isSubmitting} aria-busy={isSubmitting}>
  {isSubmitting ? 'Saving…' : 'Save'}
</button>
```

## Check E — server errors not mapped to fields (RFM-005)

### Detection
Check the submit handler's error handling. If a 422 / 400 response with field errors is handled by a toast/snackbar only, field-specific messages are lost.

### BAD — server error shown as generic toast only
```tsx
const onSubmit = handleSubmit(async (data) => {
  try {
    await createAccount(data);
  } catch (err) {
    toast.error('Something went wrong'); // "email already taken" is hidden
  }
});
```

### GOOD — server field errors set via setError
```tsx
const { setError } = useForm<FormData>({ resolver: zodResolver(schema) });
const onSubmit = handleSubmit(async (data) => {
  try {
    await createAccount(data);
  } catch (err) {
    if (err.status === 422 && err.fieldErrors) {
      Object.entries(err.fieldErrors).forEach(([field, message]) =>
        setError(field as keyof FormData, { message: String(message) })
      );
    } else {
      toast.error('Unexpected error — please try again');
    }
  }
});
```

## Check F — form not reset after success (RFM-006)

### Detection
Check the success path of the submit handler. If `reset()` is not called, stale values remain in the form after a successful submission.

### BAD — form retains values after save
```tsx
const onSubmit = handleSubmit(async (data) => {
  await updateProfile(data);
  toast.success('Profile saved!');
  // fields still show the submitted values — user must clear manually
});
```

### GOOD — form reset to defaults after success
```tsx
const { reset } = useForm<FormData>({ resolver: zodResolver(schema) });
const onSubmit = handleSubmit(async (data) => {
  await updateProfile(data);
  toast.success('Profile saved!');
  reset(); // or reset(data) to keep the saved values as the new defaults
});
```

## Checklist

- [ ] Forms use React Hook Form + Zod (or Yup / Valibot) resolver
- [ ] Every field validates against a schema before submit
- [ ] Field errors rendered adjacent to the input with `aria-describedby`
- [ ] Submit button uses `disabled={isSubmitting}` to prevent double-submit
- [ ] Server 422 field errors mapped back to individual form fields via `setError`
- [ ] `reset()` called after successful submission
