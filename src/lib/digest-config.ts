import { addUtcDays } from "@/lib/utils";

export const DIGEST_FREQUENCIES = [
  { id: "weekly", label: "Weekly", cooldownDays: 7 },
  { id: "daily", label: "Daily", cooldownDays: 1 },
] as const;

export const DIGEST_FREQUENCY_IDS = DIGEST_FREQUENCIES.map((frequency) => frequency.id) as [
  DigestFrequency,
  ...DigestFrequency[],
];

export type DigestFrequency = (typeof DIGEST_FREQUENCIES)[number]["id"];

export function isDigestFrequency(value: string | null | undefined): value is DigestFrequency {
  return DIGEST_FREQUENCIES.some((frequency) => frequency.id === value);
}

export function normalizeDigestFrequency(value: string | null | undefined): DigestFrequency {
  return isDigestFrequency(value) ? value : "weekly";
}

export function digestFrequencyLabel(value: string | null | undefined) {
  const frequency = DIGEST_FREQUENCIES.find((item) => item.id === normalizeDigestFrequency(value));
  return frequency?.label ?? "Weekly";
}

export function digestCooldownDays(value: string | null | undefined) {
  const frequency = DIGEST_FREQUENCIES.find((item) => item.id === normalizeDigestFrequency(value));
  return frequency?.cooldownDays ?? 7;
}

export function nextDigestDueAt(lastDigestAt: Date | null | undefined, frequency: string | null | undefined) {
  if (!lastDigestAt) return null;
  return addUtcDays(lastDigestAt, digestCooldownDays(frequency));
}
