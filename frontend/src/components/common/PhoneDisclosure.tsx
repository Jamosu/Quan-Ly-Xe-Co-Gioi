import { useState, type ReactNode } from 'react';
import { usePhoneLayout } from '../../hooks/usePhoneLayout';

export function PhoneDisclosure({ label, children }: { label: string; children: ReactNode }) {
  const phone = usePhoneLayout();
  const [open, setOpen] = useState(false);

  return <details className="fleet-phone-disclosure" open={!phone || open} onToggle={event => {
    if (phone && event.target === event.currentTarget) setOpen(event.currentTarget.open);
  }}>
    <summary className="md:hidden">{label}</summary>
    {children}
  </details>;
}
