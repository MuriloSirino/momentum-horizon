/** Desfazer/refazer ilimitado por instantâneos imutáveis (os traços nunca são mutados). */
export class History<T> {
  private states: T[];
  private i = 0;
  constructor(initial: T) { this.states = [initial]; }
  get current(): T { return this.states[this.i]; }
  get canUndo() { return this.i > 0; }
  get canRedo() { return this.i < this.states.length - 1; }
  push(s: T) {
    this.states.length = this.i + 1;
    this.states.push(s);
    this.i++;
  }
  undo(): T { if (this.canUndo) this.i--; return this.current; }
  redo(): T { if (this.canRedo) this.i++; return this.current; }
  reset(s: T) { this.states = [s]; this.i = 0; }
}
