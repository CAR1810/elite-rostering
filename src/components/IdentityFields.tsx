import { formatNi, NI_PATTERN, type Identity } from "@/lib/identity";

function F({ label, name, value, ...rest }: { label: string; name: keyof Identity; value?: string | null } & Omit<React.InputHTMLAttributes<HTMLInputElement>, "name" | "value">) {
  return (
    <div>
      <label className="label" htmlFor={`identity-${name}`}>{label}</label>
      <input id={`identity-${name}`} name={name} defaultValue={value ?? ""} className="input" autoComplete="off" {...rest} />
    </div>
  );
}

/** NI number, passport and next of kin inputs, shared by "My profile" and the staff record. */
export default function IdentityFields({ value }: { value: Identity | null }) {
  return (
    <div className="space-y-4">
      <div className="grid sm:grid-cols-2 gap-3">
        <F label="National Insurance number" name="ni_number" value={formatNi(value?.ni_number)} pattern={NI_PATTERN} title="Two letters, six numbers and a letter, like QQ 12 34 56 C" />
        <F label="Passport number" name="passport_number" value={value?.passport_number} />
        <F label="Passport expiry date" name="passport_expires_on" type="date" value={value?.passport_expires_on} />
        <F label="Passport country of issue" name="passport_country" value={value?.passport_country} />
      </div>
      <div className="grid sm:grid-cols-2 gap-3">
        <F label="Next of kin name" name="nok_name" value={value?.nok_name} />
        <F label="Relationship" name="nok_relationship" value={value?.nok_relationship} />
        <F label="Next of kin phone" name="nok_phone" type="tel" value={value?.nok_phone} />
        <F label="Next of kin address" name="nok_address" value={value?.nok_address} />
      </div>
    </div>
  );
}
