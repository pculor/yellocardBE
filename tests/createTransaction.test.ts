import { jest } from '@jest/globals';
import { TransactionStatus } from '../src/types';

// Mock the shared module
jest.unstable_mockModule('../src/shared', () => ({
  ddbDoc: {
    send: jest.fn(),
  },
  TABLE_NAME: 'transactions-test',
  json: (statusCode: number, body: any) => ({
    statusCode,
    body: JSON.stringify(body),
    headers: { 'content-type': 'application/json' },
  }),
  getTransactionByReference: jest.fn(),
  scheduleTransactionProcessing: jest.fn(),
}));

// Mock types.ts if needed, but it's just an enum probably
// Import everything AFTER the mock
const { handler } = await import('../src/createTransaction');
const { ddbDoc, getTransactionByReference, scheduleTransactionProcessing } = await import('../src/shared');

describe('Create Transaction Handler', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('should create a transaction successfully', async () => {
    const event = {
      body: JSON.stringify({
        amount: 100,
        currency: 'USD',
        reference: 'ref-123',
      }),
    } as any;

    (getTransactionByReference as any).mockResolvedValue(null);
    (ddbDoc.send as any).mockResolvedValue({});
    (scheduleTransactionProcessing as any).mockResolvedValue({});

    const result = await handler(event);

    expect(result.statusCode).toBe(201);
    const body = JSON.parse(result.body);
    expect(body.amount).toBe(100);
    expect(body.currency).toBe('USD');
    expect(body.reference).toBe('ref-123');
    expect(body.status).toBe(TransactionStatus.PENDING);
    expect(body.id).toBeDefined();

    expect(getTransactionByReference).toHaveBeenCalledWith('ref-123');
    expect(ddbDoc.send).toHaveBeenCalled();
    expect(scheduleTransactionProcessing).toHaveBeenCalledWith(body.id);
  });

  it('should return 400 for validation error', async () => {
    const event = {
      body: JSON.stringify({
        amount: -100, // Invalid amount
        currency: 'US', // Invalid currency length
      }),
    } as any;

    const result = await handler(event);

    expect(result.statusCode).toBe(400);
    const body = JSON.parse(result.body);
    expect(body.error).toBe('ValidationError');
  });

  it('should return 409 for duplicate reference', async () => {
    const event = {
      body: JSON.stringify({
        amount: 100,
        currency: 'USD',
        reference: 'dup-ref',
      }),
    } as any;

    (getTransactionByReference as any).mockResolvedValue({ id: 'existing-id' });

    const result = await handler(event);

    expect(result.statusCode).toBe(409);
    const body = JSON.parse(result.body);
    expect(body.error).toBe('DuplicateReference');
  });

  it('should return 500 on internal error', async () => {
     const event = {
      body: JSON.stringify({
        amount: 100,
        currency: 'USD',
        reference: 'ref-error',
      }),
    } as any;

    (getTransactionByReference as any).mockRejectedValue(new Error('DynamoDB Error'));

    const result = await handler(event);

    expect(result.statusCode).toBe(500);
    const body = JSON.parse(result.body);
    expect(body.error).toBe('InternalError');
  });
});
