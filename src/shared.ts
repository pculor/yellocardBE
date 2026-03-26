import { DynamoDBClient } from "@aws-sdk/client-dynamodb";
import { DynamoDBDocumentClient, QueryCommand } from "@aws-sdk/lib-dynamodb";
import {
  SchedulerClient,
  CreateScheduleCommand,
} from "@aws-sdk/client-scheduler";
import { LambdaClient, InvokeCommand } from "@aws-sdk/client-lambda";
import { Transaction } from "./types";

export const TABLE_NAME = process.env.TABLE_NAME ?? "transactions";

const REFERENCE_INDEX = "reference-index";

const scheduler = new SchedulerClient({});
const lambda = new LambdaClient({});

/**
 * LocalStack endpoint support:
 * We rely on AWS_ENDPOINT_URL when present.
 */
function getClient(): DynamoDBDocumentClient {
  const endpoint = process.env.AWS_ENDPOINT_URL;
  const ddb = new DynamoDBClient({
    endpoint,
    region: process.env.AWS_DEFAULT_REGION ?? "us-east-1",
    credentials: {
      accessKeyId: process.env.AWS_ACCESS_KEY_ID ?? "test",
      secretAccessKey: process.env.AWS_SECRET_ACCESS_KEY ?? "test",
    },
  });
  return DynamoDBDocumentClient.from(ddb);
}

export const ddbDoc = getClient();

export function json(statusCode: number, body: unknown) {
  return {
    statusCode,
    headers: {
      "content-type": "application/json",
      "access-control-allow-origin": "*",
      "access-control-allow-headers": "content-type,x-idempotency-key",
      "access-control-allow-methods": "GET,POST,OPTIONS",
    },
    body: JSON.stringify(body),
  };
}


/**
 * Fetch a transaction by reference (idempotency check)
 */
export const getTransactionByReference = async (
  reference: string
): Promise<Transaction | null> => {
  const result = await ddbDoc.send(
    new QueryCommand({
      TableName: TABLE_NAME,
      IndexName: REFERENCE_INDEX,
      KeyConditionExpression: "#ref = :reference",
      ExpressionAttributeNames: {
        "#ref": "reference",
      },
      ExpressionAttributeValues: {
        ":reference": reference,
      },
      Limit: 1,
    })
  );

  if (!result.Items || result.Items.length === 0) {
    return null;
  }

  return result.Items[0] as Transaction;
};


export const scheduleTransactionProcessing = async (id: string) => {
  const scheduleName = `txn-${id}-${Date.now()}`;
  const runAt = new Date(Date.now() + 5000);

  if (process.env.IS_LOCAL === "true") {
  console.log("[Scheduler-Fallback] Invoking processor directly");

  await lambda.send(
    new InvokeCommand({
      FunctionName: process.env.TRANSACTION_PROCESSOR_ARN!,
      InvocationType: "Event", // async
      Payload: Buffer.from(JSON.stringify({ id })),
    })
  );

  return;
  }
  console.log("[Scheduler] Creating schedule", {
    scheduleName,
    runAt: runAt.toISOString(),
    transactionId: id,
  });

  try {
    const result = await scheduler.send(
      new CreateScheduleCommand({
        Name: scheduleName,
        ScheduleExpression: `at(${runAt.toISOString()})`,
        FlexibleTimeWindow: { Mode: "OFF" },
        Target: {
          Arn: process.env.TRANSACTION_PROCESSOR_ARN!,
          RoleArn: process.env.SCHEDULER_ROLE_ARN!,
          Input: JSON.stringify({ id }),
        },
      })
    );

    console.log("[Scheduler] Schedule created successfully", {
      scheduleName,
      result,
    });
  } catch (error) {
    console.error("[Scheduler] Failed to create schedule", {
      error,
      scheduleName,
    });
    throw error;
  }
};