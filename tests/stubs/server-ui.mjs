export const FormCancelationReason = { UserBusy: "UserBusy", UserClosed: "UserClosed" };
// Chainable builders; show() resolves as "closed by the player" (V2.5 runtime tests open forms).
class Form {
  constructor() {
    this.buttons = [];
  }
  title(t) {
    this._title = t;
    return this;
  }
  body(t) {
    this._body = t;
    return this;
  }
  button(t) {
    this.buttons.push(t);
    return this;
  }
  button1() {
    return this;
  }
  button2() {
    return this;
  }
  show() {
    // V2.8: tests may script answers (globalThis.__formAnswers = [0, 2, ...]) and inspect the forms shown.
    (globalThis.__forms ??= []).push(this);
    const q = globalThis.__formAnswers;
    if (Array.isArray(q) && q.length) return Promise.resolve({ canceled: false, selection: q.shift() });
    return Promise.resolve({ canceled: true, cancelationReason: FormCancelationReason.UserClosed });
  }
}
export class ActionFormData extends Form {}
export class MessageFormData extends Form {}
export class ModalFormData extends Form {}
