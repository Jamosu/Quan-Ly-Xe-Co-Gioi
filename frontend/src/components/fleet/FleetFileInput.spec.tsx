import { fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { FleetFileInput, fleetDriveLinkError } from './FleetFileInput';
import { splitDocumentLinks } from '../../utils/documentLinks';
const link = 'https://drive.google.com/file/d/test/view';
it('accepts link-only evidence and rejects unsafe URLs or more than five links', () => {
  expect(fleetDriveLinkError([link])).toBe('');
  expect(fleetDriveLinkError(['javascript:alert(1)'])).not.toBe('');
  expect(fleetDriveLinkError(Array(6).fill(link))).not.toBe('');
  expect(splitDocumentLinks(` ${link}\n\n${link} `)).toEqual([link, link]);
});
it('provides a Drive link field without a local file picker', () => {
  function Form() { const [links, setLinks] = useState(''); return <FleetFileInput label="Biên bản" links={links} onLinksChange={setLinks} />; }
  render(<Form />);
  fireEvent.change(screen.getByLabelText('Biên bản - Đường dẫn'), { target: { value: link } });
  expect(screen.getByLabelText('Biên bản - Đường dẫn')).toHaveValue(link);
  expect(document.querySelector('input[type=file]')).toBeNull();
});
