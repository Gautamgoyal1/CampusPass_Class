export default function Button({ children, pending = false, pendingLabel = 'Saving…', variant = 'primary', disabled, ...props }) {
    return <button className={`button button-${variant}`} disabled={disabled || pending} aria-busy={pending} {...props}>
        {pending ? pendingLabel : children}
    </button>;
}
