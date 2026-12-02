import { isObject } from '@metamask/utils';
import type { DuplexOptions } from 'readable-stream';
import {
  BasePostMessageStream,
  PostMessageEvent,
} from '../BasePostMessageStream';
import { isValidStreamMessage } from '../utils';

export interface BrowserRuntimePostMessageStreamArgs extends DuplexOptions {
  name: string;
  target: string;
}

/**
 * The message of the error that `runtime.sendMessage` rejects with when there
 * is no listener for the message in any other extension context.
 */
const NO_RECEIVER_ERROR_MESSAGE =
  'Could not establish connection. Receiving end does not exist.';

/**
 * Check whether the given error is the error that `runtime.sendMessage` rejects
 * with when there is no receiver for the message.
 *
 * @param error - The error to check.
 * @returns Whether the error is a "no receiver" error.
 */
function isNoReceiverError(error: unknown): boolean {
  return (
    isObject(error) &&
    typeof error.message === 'string' &&
    error.message.includes(NO_RECEIVER_ERROR_MESSAGE)
  );
}

/**
 * A {@link browser.runtime} stream.
 */
export class BrowserRuntimePostMessageStream extends BasePostMessageStream {
  #name: string;

  #target: string;

  /**
   * Creates a stream for communicating with other streams across the extension
   * runtime.
   *
   * @param args - Options bag.
   * @param args.name - The name of the stream. Used to differentiate between
   * multiple streams sharing the same runtime.
   * @param args.target - The name of the stream to exchange messages with.
   */
  constructor({
    name,
    target,
    ...streamOptions
  }: BrowserRuntimePostMessageStreamArgs) {
    super(streamOptions);

    this.#name = name;
    this.#target = target;
    this._onMessage = this._onMessage.bind(this);

    this._getRuntime().onMessage.addListener(this._onMessage);

    this._handshake();
  }

  protected _postMessage(data: unknown): void {
    // This returns a Promise, which resolves if the receiver responds to the
    // message. Rather than responding to specific messages, we send new
    // messages in response to incoming messages, so we don't care about the
    // resolved value.
    const result: unknown = this._getRuntime().sendMessage({
      target: this.#target,
      data,
    });

    // Some runtimes do not return a Promise when no callback is provided.
    if (!(result instanceof Promise)) {
      return;
    }

    // The Promise rejects if there is no receiver, e.g., when the handshake is
    // sent before the other side of the stream has registered its listener.
    // This is expected, since the other side sends its own handshake once it
    // is ready, so we ignore that specific error. Any other error is rethrown
    // so that it is not silently swallowed.
    result.catch((error: unknown) => {
      if (isNoReceiverError(error)) {
        return;
      }

      throw error;
    });
  }

  private _onMessage(message: PostMessageEvent): void {
    if (!isValidStreamMessage(message) || message.target !== this.#name) {
      return;
    }

    this._onData(message.data);
  }

  private _getRuntime(): typeof browser.runtime {
    if (
      'chrome' in globalThis &&
      typeof chrome?.runtime?.sendMessage === 'function'
    ) {
      return chrome.runtime;
    }

    if (
      'browser' in globalThis &&
      typeof browser?.runtime?.sendMessage === 'function'
    ) {
      return browser.runtime;
    }

    throw new Error(
      'browser.runtime.sendMessage is not a function. This class should only be instantiated in a web extension.',
    );
  }

  _destroy(): void {
    this._getRuntime().onMessage.removeListener(this._onMessage);
  }
}
