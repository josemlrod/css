import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { verifyAccessToken } from '~/lib/access-tokens';
import { completeCapture } from '~/lib/checkout-completion';
import { convexQuery } from '~/lib/convex.server';
import { capturePayPalOrder } from '~/lib/paypal';

import { action } from './paypal-capture';

vi.mock('~/lib/convex.server', () => ({ convexQuery: vi.fn() }));
vi.mock('~/lib/access-tokens', () => ({ verifyAccessToken: vi.fn() }));

vi.mock('~/lib/checkout-completion', () => ({ completeCapture: vi.fn() }));
vi.mock('~/lib/paypal', () => ({ capturePayPalOrder: vi.fn() }));

const getCheckoutAttemptMock = vi.mocked(convexQuery);
const verifyAccessTokenMock = vi.mocked(verifyAccessToken);
const completeCaptureMock = vi.mocked(completeCapture);
const capturePayPalOrderMock = vi.mocked(capturePayPalOrder);

const checkoutAttempt = {
  _id: 'checkout-attempt-123',
  accessTokenHash: 'hashed-token',
  paypalOrderId: 'ORDER123',
  paymentStatus: 'pending',
  expiresAt: 9_999_999_999_999,
};

function captureRequest(orderId: unknown = 'ORDER123', token = 'raw-token') {
  return new Request(
    `https://example.com/paypal/capture/checkout-attempt-123?token=${token}`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ orderId }),
    },
  );
}

function actionArgs(request: Request) {
  return {
    request,
    params: { checkoutAttemptId: 'checkout-attempt-123' },
    context: {},
  } as never;
}

describe('PayPal capture action', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    getCheckoutAttemptMock.mockResolvedValue(checkoutAttempt as never);
    verifyAccessTokenMock.mockReturnValue(true);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('rejects non-POST requests before loading the Checkout Attempt', async () => {
    const response = await action(
      actionArgs(
        new Request(
          'https://example.com/paypal/capture/checkout-attempt-123?token=raw-token',
        ),
      ),
    );

    expect(response).toMatchObject({ init: { status: 405 } });
    expect(getCheckoutAttemptMock).not.toHaveBeenCalled();
  });

  it('returns 404 for an invalid token without calling PayPal', async () => {
    verifyAccessTokenMock.mockReturnValueOnce(false);

    const response = await action(actionArgs(captureRequest()));

    expect(response).toMatchObject({ init: { status: 404 } });
    expect(capturePayPalOrderMock).not.toHaveBeenCalled();
  });

  it('returns 400 when the order does not match the Checkout Attempt', async () => {
    const response = await action(actionArgs(captureRequest('OTHER_ORDER')));

    expect(response).toMatchObject({ init: { status: 400 } });
    expect(capturePayPalOrderMock).not.toHaveBeenCalled();
  });

  it('rejects an expired pending attempt without calling PayPal', async () => {
    vi.spyOn(Date, 'now').mockReturnValue(1_000);
    getCheckoutAttemptMock.mockResolvedValueOnce({
      ...checkoutAttempt,
      expiresAt: 1_000,
    } as never);

    const response = await action(actionArgs(captureRequest()));

    expect(response).toMatchObject({
      data: { ok: false, status: 'expired', error: 'Checkout expired' },
      init: { status: 409 },
    });
    expect(capturePayPalOrderMock).not.toHaveBeenCalled();
  });

  it('hands the PayPal capture to Checkout completion and returns its Payment Status', async () => {
    capturePayPalOrderMock.mockResolvedValueOnce({
      id: 'CAPTURE123',
      status: 'COMPLETED',
      amount: { value: '158.00', currency_code: 'USD' },
      custom_id: 'checkout-attempt-123',
    });
    completeCaptureMock.mockResolvedValueOnce('paid');

    const response = await action(actionArgs(captureRequest()));

    expect(completeCaptureMock).toHaveBeenCalledWith({
      status: 'COMPLETED',
      paypalOrderId: 'ORDER123',
      paypalCaptureId: 'CAPTURE123',
      amountValue: '158.00',
      currency: 'USD',
    });
    expect(response).toMatchObject({
      data: {
        ok: true,
        status: 'paid',
        checkoutAttemptId: 'checkout-attempt-123',
      },
    });
  });

  it('reports a failed capture as not ok', async () => {
    capturePayPalOrderMock.mockResolvedValueOnce({
      id: 'CAPTURE123',
      status: 'DECLINED',
      amount: { value: '158.00', currency_code: 'USD' },
      custom_id: 'checkout-attempt-123',
    });
    completeCaptureMock.mockResolvedValueOnce('failed');

    const response = await action(actionArgs(captureRequest()));

    expect(response).toMatchObject({ data: { ok: false, status: 'failed' } });
  });

  it('returns an already-paid attempt without calling PayPal', async () => {
    getCheckoutAttemptMock.mockResolvedValueOnce({
      ...checkoutAttempt,
      paymentStatus: 'paid',
    } as never);

    const response = await action(actionArgs(captureRequest()));

    expect(response).toMatchObject({ data: { ok: true, status: 'paid' } });
    expect(capturePayPalOrderMock).not.toHaveBeenCalled();
  });

  it('returns 500 when PayPal capture fails unexpectedly', async () => {
    const captureError = new Error('PayPal unavailable');
    capturePayPalOrderMock.mockRejectedValueOnce(captureError);
    const consoleErrorMock = vi
      .spyOn(console, 'error')
      .mockImplementation(() => {});

    const response = await action(actionArgs(captureRequest()));

    expect(response).toMatchObject({
      data: { ok: false, error: 'Unable to complete payment' },
      init: { status: 500 },
    });
    expect(JSON.parse(consoleErrorMock.mock.calls[0][0])).toMatchObject({
      event: 'checkout.capture_failed',
      checkoutAttemptId: 'checkout-attempt-123',
      error: { message: 'PayPal unavailable' },
    });
  });

  it('sends the Booker to the status page when completion fails after PayPal took the payment', async () => {
    capturePayPalOrderMock.mockResolvedValueOnce({
      id: 'CAPTURE123',
      status: 'COMPLETED',
      amount: { value: '158.00', currency_code: 'USD' },
    } as never);
    completeCaptureMock.mockRejectedValueOnce(new Error('Convex unavailable'));
    const consoleErrorMock = vi
      .spyOn(console, 'error')
      .mockImplementation(() => {});

    const response = await action(actionArgs(captureRequest()));

    expect(response).toMatchObject({ data: { ok: true, status: 'pending' } });
    expect(JSON.parse(consoleErrorMock.mock.calls.at(-1)![0])).toMatchObject({
      event: 'checkout.completion_failed',
      paypalCaptureId: 'CAPTURE123',
    });
  });

  it('keeps the payment error when completion fails for a capture PayPal declined', async () => {
    capturePayPalOrderMock.mockResolvedValueOnce({
      id: 'CAPTURE123',
      status: 'DECLINED',
      amount: { value: '158.00', currency_code: 'USD' },
    } as never);
    completeCaptureMock.mockRejectedValueOnce(new Error('Convex unavailable'));
    vi.spyOn(console, 'error').mockImplementation(() => {});

    const response = await action(actionArgs(captureRequest()));

    expect(response).toMatchObject({ data: { ok: false }, init: { status: 500 } });
  });
});
