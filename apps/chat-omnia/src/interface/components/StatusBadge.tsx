interface StatusBadgeProps {
  label?: string;
}

/** Badge visual puro de status do assistente. Sem lógica e sem contratos. */
function StatusBadge({ label = 'IA ativa' }: StatusBadgeProps) {
  return (
    <span className="inline-flex items-center gap-1.5 rounded-full bg-primary/10 px-2.5 py-1 text-[11px] font-medium text-primary">
      <span
        aria-hidden="true"
        className="size-1.5 rounded-full bg-primary"
      />
      {label}
    </span>
  );
}

export default StatusBadge;