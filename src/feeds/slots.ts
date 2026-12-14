export class Slots {
  private waiting: (() => void)[] = [];
  constructor(private free: number) {}

  async take(): Promise<Disposable> {
    if (this.free > 0) this.free--;
    else await new Promise<void>((go) => this.waiting.push(go));
    return { [Symbol.dispose]: () => this.give() };
  }

  private give() {
    const next = this.waiting.shift();
    if (next) next();
    else this.free++;
  }
}
