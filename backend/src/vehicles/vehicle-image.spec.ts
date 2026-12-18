import { VehiclesService } from './vehicles.service';
import { httpsDocumentUrl } from '../common/utils/document-url';

it('accepts a Drive link and blocks a binary image or a deceptive host before writing', async () => {
  const url = 'https://drive.google.com/file/d/vehicle/view';
  expect(httpsDocumentUrl(url)).toBe(url);
  expect(httpsDocumentUrl('https://files.company.test/share/vehicle')).toBe('https://files.company.test/share/vehicle');
  const service = new VehiclesService({} as never, {} as never);
  jest.spyOn(service, 'findOne').mockResolvedValue({ imageUrl: url } as never);
  for (const imageUrl of ['data:image/png;base64,AAAA', 'https://drive.google.com.example.org/photo']) {
    await expect(service.create({ imageUrl } as never, {} as never)).rejects.toThrow(/đường dẫn|liên kết/i);
    await expect(service.update(1, { imageUrl }, {} as never)).rejects.toThrow(/đường dẫn|liên kết/i);
  }
});
