import { Processor, WorkerHost } from '@nestjs/bullmq';
import type { Job } from 'bullmq';
import { SEARCH_QUEUE, type SearchJob } from '../swarm/queues';
import { CallbackService } from './callback.service';

@Processor(SEARCH_QUEUE, { concurrency: 4 })
export class SearchProcessor extends WorkerHost {
  constructor(private readonly callbacks: CallbackService) {
    super();
  }

  async process({ data }: Job<SearchJob>): Promise<void> {
    if ('callLegId' in data) await this.callbacks.callBack(data.callLegId);
    else await this.callbacks.rank(data.searchId);
  }
}
