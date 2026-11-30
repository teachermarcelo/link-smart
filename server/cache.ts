import Redis from 'ioredis';

interface CacheEntry<T> {
  value: T;
  expiresAt: number;
}

interface RateLimitBucket {
  count: number;
  resetAt: number;
}

export class CacheService {
  private redis: Redis | null = null;
  private redisReady = false;
  private memory = new Map<string, CacheEntry<string>>();
  private rateLimits = new Map<string, RateLimitBucket>();
  private maxEntries = 5000;
  public hits = 0;
  public misses = 0;

  constructor() {
    const redisUrl = process.env.REDIS_URL?.trim();
    if (redisUrl) {
      try {
        this.redis = new Redis(redisUrl, {
          lazyConnect: true,
          maxRetriesPerRequest: 1,
          enableOfflineQueue: false,
          connectTimeout: 2500,
        });
        this.redis.on('ready', () => {
          this.redisReady = true;
        });
        this.redis.on('error', () => {
          this.redisReady = false;
        });
        this.redis.on('close', () => {
          this.redisReady = false;
        });
        this.redis.connect().catch(() => {
          this.redisReady = false;
        });
      } catch {
        this.redis = null;
        this.redisReady = false;
      }
    }
  }

  public get backend(): 'REDIS' | 'MEMORY' {
    return this.redis && this.redisReady ? 'REDIS' : 'MEMORY';
  }

  public async get<T>(key: string): Promise<{ value: T | null; source: 'REDIS' | 'MEMORY' | 'ORIGIN' }> {
    if (this.redis && this.redisReady) {
      try {
        const raw = await this.redis.get(key);
        if (raw !== null) {
          this.hits += 1;
          return { value: JSON.parse(raw) as T, source: 'REDIS' };
        }
      } catch {
        this.redisReady = false;
      }
    }

    const entry = this.memory.get(key);
    if (entry) {
      if (entry.expiresAt > Date.now()) {
        this.hits += 1;
        return { value: JSON.parse(entry.value) as T, source: 'MEMORY' };
      }
      this.memory.delete(key);
    }

    this.misses += 1;
    return { value: null, source: 'ORIGIN' };
  }

  public async set<T>(key: string, value: T, ttlSeconds = 300): Promise<void> {
    const serialized = JSON.stringify(value);
    if (this.redis && this.redisReady) {
      try {
        await this.redis.set(key, serialized, 'EX', ttlSeconds);
      } catch {
        this.redisReady = false;
      }
    }

    if (this.memory.size >= this.maxEntries) {
      const oldestKey = this.memory.keys().next().value;
      if (oldestKey) this.memory.delete(oldestKey);
    }

    this.memory.set(key, {
      value: serialized,
      expiresAt: Date.now() + ttlSeconds * 1000,
    });
  }

  public async del(key: string): Promise<void> {
    if (this.redis && this.redisReady) {
      try {
        await this.redis.del(key);
      } catch {
        this.redisReady = false;
      }
    }
    this.memory.delete(key);
  }

  public async checkRateLimit(
    key: string,
    maxRequests: number,
    windowMs: number
  ): Promise<{ allowed: boolean; remaining: number; resetAt: number }> {
    const now = Date.now();
    if (this.redis && this.redisReady) {
      try {
        const redisKey = `rl:${key}`;
        const count = await this.redis.incr(redisKey);
        if (count === 1) {
          await this.redis.pexpire(redisKey, windowMs);
        }
        return {
          allowed: count <= maxRequests,
          remaining: Math.max(0, maxRequests - count),
          resetAt: now + windowMs,
        };
      } catch {
        this.redisReady = false;
      }
    }

    const bucket = this.rateLimits.get(key);
    if (!bucket || bucket.resetAt <= now) {
      const next: RateLimitBucket = { count: 1, resetAt: now + windowMs };
      this.rateLimits.set(key, next);
      return { allowed: true, remaining: maxRequests - 1, resetAt: next.resetAt };
    }

    bucket.count += 1;
    return {
      allowed: bucket.count <= maxRequests,
      remaining: Math.max(0, maxRequests - bucket.count),
      resetAt: bucket.resetAt,
    };
  }

  public getStats() {
    const total = this.hits + this.misses;
    return {
      cacheBackend: this.backend,
      cacheHits: this.hits,
      cacheMisses: this.misses,
      cacheHitRate: total > 0 ? Math.round((this.hits / total) * 100) : 100,
    };
  }
}

export const cacheService = new CacheService();
