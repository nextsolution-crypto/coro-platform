import {
  Body,
  Controller,
  Get,
  Param,
  Post,
  Query,
  Request,
  Res,
  UseGuards,
  UsePipes,
  ValidationPipe,
} from '@nestjs/common';
import type { Response } from 'express';
import { ClientJwtGuard } from './client-jwt.guard';
import { DisplayContentService } from '../display-content/display-content.service';
import type { ContentUploadInput } from '../display-content/display-content.service';
import { sendContentFile } from '../display-content/display-content.controller';
import { DisplayServiceRequestsService } from '../display-technician/display-service-requests.service';
import type { ClientRequestInput } from '../display-technician/display-service-requests.service';
import {
  ClientDisplayService,
  type ClientDisplayActor,
} from './client-display.service';
import {
  ClientDisplayListQueryDto,
  ClientDisplayObservationListQueryDto,
  SubmitDisplayCorrectionDto,
} from './dto/client-display.dto';

@Controller('client-portal/display')
@UseGuards(ClientJwtGuard)
@UsePipes(
  new ValidationPipe({
    whitelist: true,
    forbidNonWhitelisted: true,
    transform: true,
  }),
)
export class ClientDisplayController {
  constructor(private readonly display: ClientDisplayService) {}

  @Get() workspace(
    @Request() req: { clientUser: ClientDisplayActor },
    @Query() query: ClientDisplayListQueryDto,
  ) {
    return this.display.workspace(req.clientUser, query);
  }
  @Get('buildings/:buildingId/locations') locations(
    @Request() req: { clientUser: ClientDisplayActor },
    @Param('buildingId') id: string,
  ) {
    return this.display.locations(req.clientUser, id);
  }
  @Get('observations') observations(
    @Request() req: { clientUser: ClientDisplayActor },
    @Query() query: ClientDisplayObservationListQueryDto,
  ) {
    return this.display.observations(req.clientUser, query);
  }
  @Post('observations') submit(
    @Request() req: { clientUser: ClientDisplayActor },
    @Body() dto: SubmitDisplayCorrectionDto,
  ) {
    return this.display.submit(req.clientUser, dto);
  }

  @Get('plans/:publicationId/preview')
  async preview(
    @Request() req: { clientUser: ClientDisplayActor },
    @Param('publicationId') id: string,
    @Res() res: Response,
  ) {
    const file = await this.display.preview(req.clientUser, id);
    res.setHeader('Content-Type', file.mimeType);
    res.setHeader('ETag', `"${file.sha256}"`);
    res.setHeader('Cache-Control', 'private, no-store, max-age=0');
    res.setHeader('Pragma', 'no-cache');
    res.setHeader('Vary', 'Authorization');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader(
      'Content-Security-Policy',
      "default-src 'none'; img-src data:; style-src 'unsafe-inline'; sandbox",
    );
    res.send(file.bytes);
  }
}

/** Portail client : contenus d'affichage proposés à CORO (communication, publicité, sensibilisation). */
@Controller('client-portal/display/content')
@UseGuards(ClientJwtGuard)
export class ClientDisplayContentController {
  constructor(private readonly content: DisplayContentService) {}

  @Get()
  list(@Request() req: { clientUser: ClientDisplayActor }) {
    return this.content.clientList(req.clientUser);
  }

  @Post()
  submit(
    @Request() req: { clientUser: ClientDisplayActor },
    @Body() body: ContentUploadInput,
  ) {
    return this.content.clientSubmit(req.clientUser, body);
  }

  @Post(':id/retire')
  retire(
    @Request() req: { clientUser: ClientDisplayActor },
    @Param('id') id: string,
  ) {
    return this.content.clientRetire(req.clientUser, id);
  }

  @Get(':id/file')
  async file(
    @Request() req: { clientUser: ClientDisplayActor },
    @Param('id') id: string,
    @Res() res: Response,
  ) {
    sendContentFile(res, await this.content.clientFile(req.clientUser, id));
  }
}

/** Portail client : demandes de mise en service CORO Display (réalisées par CORO). */
@Controller('client-portal/display/requests')
@UseGuards(ClientJwtGuard)
export class ClientDisplayRequestsController {
  constructor(private readonly requests: DisplayServiceRequestsService) {}

  @Get()
  list(@Request() req: { clientUser: ClientDisplayActor }) {
    return this.requests.clientList(req.clientUser);
  }

  @Post()
  create(
    @Request() req: { clientUser: ClientDisplayActor },
    @Body() body: ClientRequestInput,
  ) {
    return this.requests.clientCreate(req.clientUser, body);
  }

  @Post(':id/messages')
  message(
    @Request() req: { clientUser: ClientDisplayActor },
    @Param('id') id: string,
    @Body() body: { body?: string },
  ) {
    return this.requests.clientMessage(req.clientUser, id, body.body);
  }

  @Post(':id/cancel')
  cancel(
    @Request() req: { clientUser: ClientDisplayActor },
    @Param('id') id: string,
  ) {
    return this.requests.clientCancel(req.clientUser, id);
  }

  @Get(':id/photo')
  async photo(
    @Request() req: { clientUser: ClientDisplayActor },
    @Param('id') id: string,
    @Res() res: Response,
  ) {
    const file = await this.requests.clientPhoto(req.clientUser, id);
    res.setHeader('Content-Type', file.mimeType);
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.send(file.bytes);
  }
}
