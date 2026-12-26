import { Injectable, Logger, type OnApplicationShutdown } from '@nestjs/common';
import { Redis } from 'ioredis';
import { Observable, Subject } from 'rxjs';
import { Config } from '../config';

const channelOf = (searchId: string) => `swarm:${searchId}`;

/** Tells open boards, on any instance, that a search has changed. */
@Injectable()
export class BoardFeed implements OnApplicationShutdown {
  private readonly logger = new Logger(BoardFeed.name);
  private readonly publisher: Redis;
  private readonly subscriber: Redis;
  private readonly channels = new Map<string, { changes: Subject<void>; watchers: number }>();

  constructor(config: Config) {
    const url = config.get('REDIS_URL', { infer: true });
    this.publisher = new Redis(url);
    this.subscriber = new Redis(url);
    for (const redis of [this.publisher, this.subscriber]) {
      redis.on('error', (error) => this.logger.warn(`Redis: ${error.message}`));
    }
    this.subscriber.on('message', (channel) => this.channels.get(channel)?.changes.next());
  }

  /** Never throws: a call matters more than the board showing it. */
  changed(searchId: string): void {
    this.publisher
      .publish(channelOf(searchId), '')
      .catch((error) => this.logger.warn(`Could not update a board: ${String(error)}`));
  }

  /** Emits once it is listening, then on every change. */
  watch(searchId: string): Observable<void> {
    const name = channelOf(searchId);
    return new Observable((watcher) => {
      const channel = this.channels.get(name) ?? { changes: new Subject<void>(), watchers: 0 };
      this.channels.set(name, channel);
      channel.watchers++;
      const changes = channel.changes.subscribe(watcher);
      // Repeating it is harmless, and says when it has taken effect.
      this.subscriber.subscribe(name).then(
        () => watcher.next(),
        (error) => watcher.error(error),
      );
      return () => {
        changes.unsubscribe();
        if (--channel.watchers > 0) return;
        this.channels.delete(name);
        this.subscriber.unsubscribe(name).catch(() => undefined);
      };
    });
  }

  onApplicationShutdown() {
    this.publisher.disconnect();
    this.subscriber.disconnect();
  }
}
