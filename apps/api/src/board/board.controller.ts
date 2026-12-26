import { Controller, Get, Param, Sse } from '@nestjs/common';
import { map, type Observable } from 'rxjs';
import { BoardService } from './board.service';
import type { BoardState, BoardSummary } from './board-state';

/** Public and read-only. */
@Controller('swarms')
export class BoardController {
  constructor(private readonly board: BoardService) {}

  @Get()
  recent(): Promise<BoardSummary[]> {
    return this.board.recent();
  }

  @Get(':id')
  state(@Param('id') id: string): Promise<BoardState> {
    return this.board.state(id);
  }

  @Sse(':id/events')
  async events(@Param('id') id: string): Promise<Observable<{ data: BoardState }>> {
    return (await this.board.follow(id)).pipe(map((data) => ({ data })));
  }
}
