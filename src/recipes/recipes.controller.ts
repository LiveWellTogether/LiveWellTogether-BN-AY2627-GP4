import { Controller, Get, Inject, Param, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { JwtAuthGuard } from '../auth/jwt-auth.guard.js';
import { RecipesService } from './recipes.service.js';

@ApiTags('recipes')
@ApiBearerAuth('access-token')
@Controller('recipes')
@UseGuards(JwtAuthGuard)
export class RecipesController {
  constructor(@Inject(RecipesService) private readonly recipes: RecipesService) {}

  @Get() list() {
    return this.recipes.list();
  }

  @Get(':id') get(@Param('id') id: string) {
    return this.recipes.get(id);
  }
}
