import { jest } from '@jest/globals';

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
}));

// Import everything AFTER the mock
const { handler } = await import('../src/listTransactions');
const { ddbDoc } = await import('../src/shared');

describe('List Transactions Handler', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('should list transactions successfully', async () => {
    const event = {
      queryStringParameters: {
        limit: '5',
      },
    } as any;

    const mockItems = [
      { id: '1', amount: 100, currency: 'USD' },
      { id: '2', amount: 200, currency: 'EUR' },
    ];

    (ddbDoc.send as any).mockResolvedValue({
      Items: mockItems,
      LastEvaluatedKey: { id: '2' },
    });

    const result = await handler(event);

    expect(result.statusCode).toBe(200);
    const body = JSON.parse(result.body);
    expect(body.items).toHaveLength(2);
    expect(body.items).toEqual(mockItems);
    expect(body.nextKey).toBe(encodeURIComponent(JSON.stringify({ id: '2' })));

    expect(ddbDoc.send).toHaveBeenCalled();
  });

  it('should handle pagination with lastKey', async () => {
    const lastKey = { id: 'some-id' };
    const event = {
      queryStringParameters: {
        lastKey: encodeURIComponent(JSON.stringify(lastKey)),
      },
    } as any;

    (ddbDoc.send as any).mockResolvedValue({
      Items: [],
    });

    const result = await handler(event);

    expect(result.statusCode).toBe(200);
    expect(ddbDoc.send).toHaveBeenCalledWith(
      expect.objectContaining({
        input: expect.objectContaining({
          ExclusiveStartKey: lastKey,
        }),
      })
    );
  });

  it('should return 500 on internal error', async () => {
    const event = {} as any;

    (ddbDoc.send as any).mockRejectedValue(new Error('Scan Error'));

    const result = await handler(event);

    expect(result.statusCode).toBe(500);
    const body = JSON.parse(result.body);
    expect(body.error).toBe('InternalServerError');
  });
});
