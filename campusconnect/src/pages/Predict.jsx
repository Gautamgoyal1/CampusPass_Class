import { useEffect, useRef, useState } from 'react';
import { predictPlacement } from '../api';
import { useSubmission } from '../hooks/useSubmission';
import Button from '../components/Button';
import { Notice, PendingNote } from '../components/Feedback';

const initialForm = { cgpa: '8.2', internships: '2', projects: '4', coding_score: '75' };
const fields = [
    { name: 'cgpa', label: 'CGPA', max: 10, step: 'any', hint: 'Your grade point average, from 0 to 10.' },
    { name: 'internships', label: 'Internships', max: 10, step: '1', hint: 'Completed internships, from 0 to 10.' },
    { name: 'projects', label: 'Projects', max: 20, step: '1', hint: 'Completed projects, from 0 to 20.' },
    { name: 'coding_score', label: 'Coding score', max: 100, step: 'any', hint: 'Your assessment score, from 0 to 100.' },
];

export default function Predict() {
    const [form, setForm] = useState(initialForm);
    const [result, setResult] = useState(null);
    const [error, setError] = useState('');
    const { pending, run } = useSubmission();
    const controller = useRef(null);
    useEffect(() => () => controller.current?.abort(), []);

    function change(event) { setForm({ ...form, [event.target.name]: event.target.value }); setResult(null); setError(''); }
    function submit(event) {
        event.preventDefault();
        run(async () => {
            setError(''); setResult(null);
            controller.current = new AbortController();
            try {
                const response = await predictPlacement(Object.fromEntries(Object.entries(form).map(([key, value]) => [key, Number(value)])), controller.current.signal);
                setResult(response);
            } catch (error) { if (error.name !== 'AbortError') setError(error.message); }
        });
    }

    const percent = result ? Math.round(result.placed_probability * 100) : 0;
    return <main id="main-content" className="container">
        <section className="page-heading"><div><p className="eyebrow">Student opportunities / Learning tool</p><h1>Placement Predictor</h1><p>Explore how a model estimates placement probability from a student profile.</p></div></section>
        <div className="disclaimer"><strong>A classroom demonstration, not a career assessment.</strong><p>This model is trained on synthetic, made-up data. Never use its predictions to make real decisions about people.</p></div>
        <div className="predict-layout"><section className="panel"><h2>Student profile</h2><p className="muted">Adjust the values to explore the demo. All fields are required.</p>
            <form className="form" onSubmit={submit} aria-busy={pending}><div className="form-grid">{fields.map(({ name, label, max, step, hint }) => <label key={name}>{label}<input type="number" name={name} min="0" max={max} step={step} value={form[name]} onChange={change} disabled={pending} required aria-describedby={`${name}-hint`} /><span className="field-hint" id={`${name}-hint`}>{hint}</span></label>)}</div>
                {error && <Notice>{error}</Notice>}
                <Button type="submit" pending={pending} pendingLabel="Calculating estimate…">Calculate estimate</Button>
                {pending && <PendingNote>Requesting a prediction.</PendingNote>}
            </form>
        </section><section className="panel prediction-panel" aria-labelledby="prediction-title" aria-live="polite"><p className="eyebrow">Model output</p><h2 id="prediction-title">{result ? 'Your demo estimate' : 'A starting point for exploration.'}</h2>
            {result ? <><div className="prediction-value">{percent}<span>%</span></div><p>Estimated placement probability</p><div className="probability-track" role="progressbar" aria-label="Estimated placement probability" aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent}><span style={{ width: `${percent}%` }} /></div><dl className="prediction-meta"><div><dt>Model classification</dt><dd>{result.label}</dd></div><div><dt>Model version</dt><dd>{result.model_version}</dd></div></dl><p className="muted">This estimate reflects patterns in fictional training data. It does not measure your potential or guarantee an outcome.</p></> : <><p className="muted">Complete the profile and calculate an estimate to see the probability, model classification, and version here.</p><div className="prediction-placeholder">{pending ? 'Calculating…' : 'Awaiting your profile'}</div><p className="muted">Only the profile values are sent to the prediction service. Your name and email are not included.</p></>}
        </section></div>
    </main>;
}
