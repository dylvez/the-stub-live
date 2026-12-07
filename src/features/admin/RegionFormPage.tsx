import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Helmet } from 'react-helmet-async';
import { Button } from '@/components/ui';
import { NotFound } from '@/components/layout/NotFound';
import { actionProblem, saveRegion } from '@/services/firebase/adminActions';
import type { Region } from '@/types/admin';
import { RegionFrame } from './RegionFrame';
import { Field, control } from './Field';
import { TIME_ZONES, parsePosition } from './lib/forms';
import { useAdmin } from './useAdmin';

function RegionForm({ region, onSaved }: { region: Region | null; onSaved?: () => void }): React.JSX.Element {
  const navigate = useNavigate();
  const [name, setName] = useState(region?.name ?? '');
  const [state, setState] = useState(region?.state ?? '');
  const [centre, setCentre] = useState(region ? `${region.lat}, ${region.lng}` : '');
  const [radius, setRadius] = useState(region ? String(region.radiusMiles) : '50');
  const [timeZone, setTimeZone] = useState(region?.timeZone || 'America/New_York');
  const [status, setStatus] = useState<'draft' | 'live'>(region?.status ?? 'draft');
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState('');
  const [note, setNote] = useState('');
  const messageRef = useRef<HTMLParagraphElement>(null);

  useEffect(() => { if (problem || note) messageRef.current?.focus(); }, [problem, note]);

  const zones = TIME_ZONES.some((z) => z.value === timeZone) ? TIME_ZONES : [...TIME_ZONES, { value: timeZone, label: timeZone }];

  async function save(): Promise<void> {
    const position = parsePosition(centre);
    if (!position) {
      setNote('');
      setProblem('Give the centre as two numbers, latitude then longitude, for example 37.5407, -77.4360.');
      return;
    }
    setSaving(true);
    setProblem('');
    setNote('');
    try {
      const id = await saveRegion(region?.id ?? '', { name, state, ...position, radiusMiles: Number(radius), timeZone, status });
      if (region) {
        setNote('The region was saved.');
        onSaved?.();
      } else {
        void navigate(`/admin/${encodeURIComponent(id)}/sources`, { state: { note: `${name.trim()} was added as a region. Add its first venue website below.` } });
      }
    } catch (err) {
      setProblem(actionProblem(err));
    } finally {
      setSaving(false);
    }
  }

  return (
    <form className="mt-3 space-y-4" noValidate onSubmit={(e) => { e.preventDefault(); void save(); }}>
      <Field label="Name" hint="The city, for example Norfolk.">
        {(props) => <input {...props} type="text" autoComplete="off" className={control} value={name} onChange={(e) => setName(e.target.value)} />}
      </Field>
      <Field label="State" hint="Two letters, for example VA.">
        {(props) => <input {...props} type="text" autoComplete="off" maxLength={2} className={`${control} max-w-24 uppercase`} value={state} onChange={(e) => setState(e.target.value)} />}
      </Field>
      <Field label="Centre" hint="Latitude, then longitude, for example 37.5407, -77.4360. In Google Maps, right-click the middle of the city and the two numbers are shown to copy.">
        {(props) => <input {...props} type="text" autoComplete="off" className={control} value={centre} onChange={(e) => setCentre(e.target.value)} />}
      </Field>
      <Field label="How far it reaches, in miles" hint="From 1 to 150. Rooms must be inside this distance from the centre.">
        {(props) => <input {...props} type="number" inputMode="numeric" min={1} max={150} className={`${control} max-w-32`} value={radius} onChange={(e) => setRadius(e.target.value)} />}
      </Field>
      <Field label="Time zone" hint="Show times that a venue gives without a time zone are read as this region’s clock.">
        {(props) => (
          <select {...props} className={control} value={timeZone} onChange={(e) => setTimeZone(e.target.value)}>
            {zones.map((zone) => <option key={zone.value} value={zone.value}>{zone.label}</option>)}
          </select>
        )}
      </Field>
      <fieldset>
        <legend className="mb-1 text-sm font-semibold text-stub-text">Draft or live</legend>
        <label className="flex min-h-11 items-center gap-3 text-stub-text">
          <input type="radio" name="region-status" className="h-6 w-6 shrink-0" checked={status === 'draft'} onChange={() => setStatus('draft')} />
          <span>Draft: its sources are read, but none of its shows are in the app.</span>
        </label>
        <label className="flex min-h-11 items-center gap-3 text-stub-text">
          <input type="radio" name="region-status" className="h-6 w-6 shrink-0" checked={status === 'live'} onChange={() => setStatus('live')} />
          <span>Live: the shows of its live sources are in the app.</span>
        </label>
      </fieldset>

      {(problem || note) && (
        <p ref={messageRef} tabIndex={-1} role={problem ? 'alert' : 'status'} className={`font-semibold ${problem ? 'text-stub-coral' : 'text-stub-text'}`}>{problem || note}</p>
      )}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" loading={saving}>{region ? 'Save the region' : 'Add the region'}</Button>
        {!region && (
          <Link to="/admin" className="inline-flex min-h-11 items-center justify-center rounded-md border-2 border-stub-text px-4 text-sm font-semibold text-stub-text hover:bg-stub-surface-hover">Cancel</Link>
        )}
      </div>
    </form>
  );
}

/** A region's own settings: where it is, its clock, and whether it is live. The owner only. */
export function RegionSettingsPage(): React.JSX.Element {
  return (
    <RegionFrame active="settings" pageTitle="settings" heading="Settings: where this region is, and whether it is live">
      {(region, admin, reload) => (
        admin.role !== 'owner' ? (
          <p className="mt-3 text-stub-text">Only the owner can change a region’s settings.</p>
        ) : !region.editable ? (
          <p className="mt-3 text-stub-text">This region’s settings are still kept in the app’s code. They can be changed here once its venue sites have been moved over.</p>
        ) : (
          <RegionForm key={region.id} region={region} onSaved={reload} />
        )
      )}
    </RegionFrame>
  );
}

/** Add a region. The owner only; anyone else sees "Page not found". */
export function NewRegionPage(): React.JSX.Element {
  const { admin } = useAdmin();
  if (!admin || admin.role !== 'owner') return <NotFound />;
  return (
    <div className="mx-auto w-full max-w-2xl px-4 pb-28 pt-4 text-stub-text">
      <Helmet><title>Add a region — Admin — The Stub Live</title></Helmet>
      <nav aria-label="Admin">
        <Link to="/admin" className="inline-flex min-h-11 items-center text-sm text-stub-text underline underline-offset-4">All regions</Link>
      </nav>
      <h1 className="sb-display sb-print text-5xl text-stub-text">Add a region</h1>
      <p className="mt-2 text-stub-muted">A region is a city and the area around it. Start it as a draft, add its venue websites, and make it live when its shows look right.</p>
      <RegionForm region={null} />
    </div>
  );
}
