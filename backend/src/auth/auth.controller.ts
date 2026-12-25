import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Post,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { Role } from '@prisma/client';
import { Request, Response } from 'express';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { AllowAnonymous } from '../common/decorators/public.decorator';
import { Roles } from '../common/decorators/roles.decorator';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { AuthService, REMEMBER_COOKIE_MS } from './auth.service';
import { UserPresenceService } from '../users/user-presence.service';
import { LoginDto, RememberedLoginDto } from './dto/login.dto';
import { CatalogWrite } from '../common/guards/catalog-write.guard';
import { RegisterDto } from './dto/register.dto';
import { MobileLoginDto, MobileRefreshDto } from './dto/mobile-session.dto';
import { SsoLoginDto } from './dto/sso-login.dto';

const deviceCookie = 'fleet_remember';
const deviceOptions = {
  path: '/api/auth', httpOnly: true, secure: process.env.NODE_ENV === 'production', sameSite: 'strict' as const,
};
const setSessionCookie = (response: Response, name: string, token: string) => {
  response.cookie(name, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: process.env.NODE_ENV === 'production' ? 'none' : 'lax',
    maxAge: 7 * 24 * 60 * 60 * 1000, // 7 ngày
  });
};

@ApiTags('Auth - Xác Thực & Phân Quyền')
@Controller('auth')
export class AuthController {
  constructor(
    private readonly authService: AuthService,
    private readonly userPresenceService: UserPresenceService,
  ) {}

  @Roles(Role.SUPER_ADMIN)
  @Post('register')
  @CatalogWrite('delete')
  @ApiOperation({ summary: 'Đăng ký tài khoản người dùng nội bộ' })
  @ApiResponse({ status: 201, description: 'Tạo tài khoản thành công' })
  async register(@Body() dto: RegisterDto) {
    return this.authService.register(dto);
  }

  @AllowAnonymous()
  @Post('login')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Đăng nhập hệ thống (Lấy JWT Token)' })
  @ApiResponse({ status: 200, description: 'Đăng nhập thành công' })
  async login(
    @Body() dto: LoginDto,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ) {
    let device: string | undefined;
    const result = await this.authService.login(dto, value => { device = value; });
    if (result.user.application === 'FLEET') {
      await this.authService.forgetBrowser(request.cookies?.[deviceCookie]);
      if (device) response.cookie(deviceCookie, device, { ...deviceOptions, maxAge: REMEMBER_COOKIE_MS });
      else response.clearCookie(deviceCookie, deviceOptions);
    }

    if (result?.user?.id) {
      this.userPresenceService.recordActivity(result.user.id, 'WEB');
    }

    // Set cookie cho browser/proxy Vite
    setSessionCookie(response, dto.application === 'UNIT_DISPATCH' ? 'unit_dispatch_token' : 'access_token', result.accessToken);

    return result;
  }

  @AllowAnonymous()
  @Post('remembered')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Khôi phục tài khoản Fleet trên thiết bị cá nhân đã ghi nhớ' })
  async remembered(
    @Body() dto: RememberedLoginDto,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ) {
    const device = request.cookies?.[deviceCookie];
    const result = await this.authService.rememberedLogin(device, dto.workplaceToken, next => {
      response.cookie(deviceCookie, next, { ...deviceOptions, maxAge: REMEMBER_COOKIE_MS });
    });
    if (!result) return { restored: false };
    this.userPresenceService.recordActivity(result.user.id, 'WEB');
    setSessionCookie(response, 'access_token', result.accessToken);
    return result;
  }

  @AllowAnonymous()
  @Post('sso')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Đăng nhập bằng token Workspace THACO (SSO)' })
  @ApiResponse({ status: 200, description: 'Đăng nhập thành công, cùng dạng với /auth/login' })
  async ssoLogin(
    @Body() dto: SsoLoginDto,
    @Res({ passthrough: true }) response: Response,
    @Req() request: Request,
  ) {
    const result = await this.authService.ssoLogin(dto.token);
    await this.authService.forgetBrowser(request.cookies?.[deviceCookie], result.user.id);
    this.userPresenceService.recordActivity(result.user.id, 'WEB');
    setSessionCookie(response, 'access_token', result.accessToken);
    return result;
  }

  @AllowAnonymous()
  @Post('mobile-login')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Đăng nhập app di động tài xế' })
  @ApiResponse({ status: 200, description: 'Đăng nhập thành công' })
  async mobileLogin(@Body() dto: MobileLoginDto) {
    const result = await this.authService.mobileLogin(dto);
    if (result?.user?.id) {
      this.userPresenceService.recordActivity(result.user.id, 'MOBILE');
    }
    return result;
  }

  @AllowAnonymous()
  @Post('mobile-refresh')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Làm mới token app di động tài xế' })
  async mobileRefresh(@Body() dto: MobileRefreshDto) {
    return this.authService.refreshMobileSession(dto);
  }

  @UseGuards(JwtAuthGuard)
  @Post('heartbeat')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Gửi nhịp tim định kỳ (Heartbeat) cập nhật trạng thái Online thực tế' })
  async heartbeat(
    @CurrentUser('id') userId: number,
    @Body() body: { platform?: 'WEB' | 'MOBILE' },
  ) {
    if (userId) {
      this.userPresenceService.recordActivity(userId, body?.platform || 'WEB');
    }
    return { ok: true, timestamp: Date.now() };
  }

  @Post('logout')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Đăng xuất khỏi hệ thống' })
  async logout(
    @CurrentUser('id') userId: number,
    @CurrentUser('application') application: string,
    @Res({ passthrough: true }) response: Response,
    @Req() request: Request,
  ) {
    if (userId) {
      this.userPresenceService.setOffline(userId);
    }
    if (application === 'FLEET') {
      await this.authService.forgetBrowser(request.cookies?.[deviceCookie]);
      response.clearCookie(deviceCookie, deviceOptions);
    }
    response.clearCookie(application === 'UNIT_DISPATCH' ? 'unit_dispatch_token' : 'access_token');
    return { message: 'Đăng xuất thành công' };
  }

  @UseGuards(JwtAuthGuard)
  @Get('profile')
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Lấy thông tin tài khoản đang đăng nhập' })
  @ApiResponse({ status: 200, description: 'Thông tin tài khoản' })
  async getProfile(@CurrentUser('id') userId: number) {
    return this.authService.getProfile(userId);
  }
}
