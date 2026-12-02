import { BrowserRuntimePostMessageStream } from './BrowserRuntimePostMessageStream';

describe('BrowserRuntimePostMessageStream', () => {
  beforeEach(() => {
    const addListener = jest.fn();
    const sendMessage = jest.fn().mockImplementation((message) => {
      // Propagate message to all listeners.
      addListener.mock.calls.forEach(([listener]) => {
        setTimeout(() => listener(message));
      });
    });

    Object.assign(global, {
      chrome: undefined,
      browser: {
        runtime: {
          sendMessage,
          onMessage: {
            addListener,
            removeListener: jest.fn(),
          },
        },
      },
    });
  });

  it('throws if browser.runtime.sendMessage is not a function', () => {
    // @ts-expect-error - Invalid function type.
    browser.runtime.sendMessage = undefined;

    expect(
      () => new BrowserRuntimePostMessageStream({ name: 'foo', target: 'bar' }),
    ).toThrow(
      'browser.runtime.sendMessage is not a function. This class should only be instantiated in a web extension.',
    );

    // @ts-expect-error - Invalid function type.
    browser.runtime.sendMessage = 'foo';

    expect(
      () => new BrowserRuntimePostMessageStream({ name: 'foo', target: 'bar' }),
    ).toThrow(
      'browser.runtime.sendMessage is not a function. This class should only be instantiated in a web extension.',
    );

    // @ts-expect-error - Invalid function type.
    browser.runtime = undefined;

    expect(
      () => new BrowserRuntimePostMessageStream({ name: 'foo', target: 'bar' }),
    ).toThrow(
      'browser.runtime.sendMessage is not a function. This class should only be instantiated in a web extension.',
    );

    // @ts-expect-error - Invalid function type.
    browser = undefined;

    expect(
      () => new BrowserRuntimePostMessageStream({ name: 'foo', target: 'bar' }),
    ).toThrow(
      'browser.runtime.sendMessage is not a function. This class should only be instantiated in a web extension.',
    );
  });

  it('supports chrome.runtime', () => {
    const addListener = jest.fn();
    const sendMessage = jest.fn().mockImplementation((message) => {
      // Propagate message to all listeners.
      addListener.mock.calls.forEach(([listener]) => {
        setTimeout(() => listener(message));
      });
    });

    Object.assign(global, {
      browser: undefined,
      chrome: {
        runtime: {
          sendMessage,
          onMessage: {
            addListener,
            removeListener: jest.fn(),
          },
        },
      },
    });

    expect(
      () => new BrowserRuntimePostMessageStream({ name: 'foo', target: 'bar' }),
    ).not.toThrow();
  });

  describe('when `sendMessage` returns a Promise', () => {
    /**
     * Mock `browser.runtime.sendMessage` to return the given Promise, and
     * create a stream, which sends a handshake message.
     *
     * @param promise - The Promise to return from `sendMessage`.
     * @returns The Promise returned by the rejection handler that the stream
     * attached to the given Promise.
     */
    function createStreamWithSendMessageResult(
      promise: Promise<unknown>,
    ): Promise<unknown> {
      const catchSpy = jest.spyOn(promise, 'catch');
      const sendMessageSpy = jest
        .spyOn(browser.runtime, 'sendMessage')
        .mockReturnValue(promise);

      const stream = new BrowserRuntimePostMessageStream({
        name: 'foo',
        target: 'bar',
      });
      stream.destroy();

      expect(sendMessageSpy).toHaveBeenCalledWith({
        target: 'bar',
        data: 'SYN',
      });
      expect(catchSpy).toHaveBeenCalledTimes(1);

      return catchSpy.mock.results[0].value;
    }

    it('ignores the rejection if there is no receiver', async () => {
      const handled = createStreamWithSendMessageResult(
        Promise.reject(
          new Error(
            'Could not establish connection. Receiving end does not exist.',
          ),
        ),
      );

      expect(await handled).toBeUndefined();
    });

    it('does not ignore other rejections', async () => {
      const error = new Error('Extension context invalidated.');
      const handled = createStreamWithSendMessageResult(Promise.reject(error));

      await expect(handled).rejects.toBe(error);
    });

    it('does not ignore rejections that are not errors', async () => {
      // eslint-disable-next-line prefer-promise-reject-errors
      const handled = createStreamWithSendMessageResult(Promise.reject('foo'));

      await expect(handled).rejects.toBe('foo');
    });

    it('does nothing if the Promise resolves', async () => {
      const handled = createStreamWithSendMessageResult(Promise.resolve());

      expect(await handled).toBeUndefined();
    });
  });

  it('can communicate between streams and be destroyed', async () => {
    // Initialize sender stream
    const streamA = new BrowserRuntimePostMessageStream({
      name: 'a',
      target: 'b',
    });

    // Initialize receiver stream. Multiplies incoming values by 5 and
    // returns them.
    const streamB = new BrowserRuntimePostMessageStream({
      name: 'b',
      target: 'a',
    });

    streamB.on('data', (value) => streamB.write(value * 5));

    // Get a deferred Promise for the result
    const responsePromise = new Promise((resolve) => {
      streamA.once('data', (num) => {
        resolve(Number(num));
      });
    });

    // Write to stream A, triggering a response from stream B
    streamA.write(111);

    expect(await responsePromise).toBe(555);

    const throwingListener = (data: any) => {
      throw new Error(`Unexpected data on stream: ${data}`);
    };

    streamA.once('data', throwingListener);
    streamB.once('data', throwingListener);

    browser.runtime.sendMessage(new Event('message'));

    // Destroy streams and confirm that they were destroyed
    streamA.destroy();
    streamB.destroy();
    expect(streamA.destroyed).toBe(true);
    expect(streamB.destroyed).toBe(true);
  });
});
