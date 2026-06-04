export function MetricCard({
  label,
  value,
  detail,
  tone = "teal",
}: {
  label: string;
  value: string;
  detail: string;
  tone?: "teal" | "sky" | "amber" | "rose";
}) {
  const tones = {
    teal: "text-teal-300",
    sky: "text-sky-300",
    amber: "text-amber-300",
    rose: "text-rose-300",
  };

  return (
    <section className="rounded-lg border border-white/10 bg-white/[0.035] p-4">
      <p className="text-xs font-medium uppercase text-[#8fa3ad]">{label}</p>
      <p className={`mt-3 text-2xl font-semibold ${tones[tone]}`}>{value}</p>
      <p className="mt-2 text-sm text-[#aebec3]">{detail}</p>
    </section>
  );
}
