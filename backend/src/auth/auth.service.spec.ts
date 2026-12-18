import { UnauthorizedException } from '@nestjs/common';
import { Role, Unit } from '@prisma/client';
import { randomBytes } from 'crypto';
import * as bcrypt from 'bcrypt';
import { AuthService } from './auth.service';

describe('Sign in', () => {
  const username = 'test.user';
  const password = randomBytes(24).toString('hex');
  const findFirst = jest.fn();
  const auth = new AuthService({ user: { findFirst } } as never, { sign: () => 'token' } as never);

  it('accepts a correct password after the fifth failure and resets the notice', async () => {
    findFirst.mockResolvedValue({ id: 1, username, role: Role.SUPER_ADMIN, unit: Unit.TOAN_KLH,
      isActive: true, passwordHash: await bcrypt.hash(password, 4) });
    const fail = async (name = username) => {
      const exception = await auth.login({ username: name, password: 'invalid-test-input' }).catch(error => error);
      expect(exception).toBeInstanceOf(UnauthorizedException);
      return exception.getResponse().code;
    };
    for (let i = 0; i < 4; i++) expect(await fail()).toBeUndefined();
    expect(await fail('other')).toBeUndefined();
    expect(await fail(username.toUpperCase())).toBe('LOGIN_HELP');
    await expect(auth.login({ username, password })).resolves.toMatchObject({ accessToken: 'token' });
    expect(await fail()).toBeUndefined();
  });

  it.each([null, { isActive: true, passwordHash: null }, { isActive: false }])('rejects unavailable accounts', async user => {
    findFirst.mockResolvedValue(user);
    await expect(auth.login({ username, password })).rejects.toThrow(UnauthorizedException);
    await expect(auth.mobileLogin({ username, password, deviceId: 'test-device' })).rejects.toThrow(UnauthorizedException);
  });
});
