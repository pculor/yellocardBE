import { PutCommand, QueryCommand } from "@aws-sdk/lib-dynamodb";
import { v4 as uuidv4 } from "uuid";
import type { APIGatewayProxyEventV2 } from "aws-lambda";
import z from "zod";
import { ddbDoc, TABLE_NAME, json, getTransactionByReference, scheduleTransactionProcessing } from "./shared";
import { TransactionStatus } from './types';
import { createTransactionSchema } from "./utils";


export async function handler(event: APIGatewayProxyEventV2) {
  try {
    const body = event.body ? JSON.parse(event.body) : {};
    const parsed = createTransactionSchema.safeParse(body);

    if (!parsed.success) {
      return {
        statusCode: 400,
        body: JSON.stringify({
          error: "ValidationError",
          details: z.treeifyError(parsed.error),
        }),
      };
    }

    const { amount, currency, reference } = parsed.data;

    // Check for existing transaction
    const existing = await getTransactionByReference(reference);

    if (existing) {
      return {
        statusCode: 409,
        body: JSON.stringify({
          error: "DuplicateReference",
          message: "Transaction with this reference already exists",
          transaction: existing,
        }),
      };
    }
    const now = new Date().toISOString();

    const tx = {
      id: uuidv4(),
      amount: amount,
      currency: currency,
      reference: reference,
      status: TransactionStatus.PENDING,
      createdAt: now,
      updatedAt: now,
    };

    await ddbDoc.send(new PutCommand({
      TableName: TABLE_NAME,
      Item: tx,
      ConditionExpression: "attribute_not_exists(id)",
    }));

    await scheduleTransactionProcessing(tx.id);

    console.log("[CreateTransaction] Scheduled processing", {
    transactionId: tx.id,
    });

    console.log("Transaction Created", JSON.stringify({ type: "TransactionCreated", payload: tx }));

    return json(201, tx);
  } catch (err: any) {
    console.error("createTransaction error", err);
    return json(500, { error: "InternalError" });
  }
}
