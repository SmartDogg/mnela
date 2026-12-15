import { Module } from '@nestjs/common';

import { MemoryService } from '../memory/memory.service.js';
import { ToolsService } from './tools.service.js';

@Module({
  providers: [ToolsService, MemoryService],
  exports: [ToolsService, MemoryService],
})
export class ToolsModule {}
