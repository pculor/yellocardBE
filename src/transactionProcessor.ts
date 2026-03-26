import { UpdateCommand, GetCommand } from "@aws-sdk/lib-dynamodb";
import { ddbDoc, TABLE_NAME, json } from "./shared";
import { TransactionStatus } from "./types";
import { sleep } from "./utils";

export const handler = async (event: { id: string }) => {
    console.log("[Processor] Lambda invoked", {
    event,
    time: new Date().toISOString(),
  });

   const { id } = event;

   if (!id) {
    console.error("[Processor] Missing transaction ID");
    return;
  }

  console.log("[Processor] Processing transaction", { id });

  const now = () => new Date().toISOString();

  try {
    // 1. Fetch transaction
    const result = await ddbDoc.send(
      new GetCommand({
        TableName: TABLE_NAME,
        Key: { id },
      })
    );

    if (!result.Item) {
      console.warn("Transaction not found:", id);
      return;
    }

    if (result.Item.status !== TransactionStatus.PENDING) {
      console.log("Already processed:", id);
      return;
    }

    // 2. PROCESS Transaction (idempotent)
    await ddbDoc.send(
      new UpdateCommand({
        TableName: TABLE_NAME,
        Key: { id },
        UpdateExpression: "SET #s = :processing, updatedAt = :now",
        ConditionExpression: "#s = :pending",
        ExpressionAttributeNames: { "#s": "status" },
        ExpressionAttributeValues: {
          ":processing": TransactionStatus.PROCESSING,
          ":pending": TransactionStatus.PENDING,
          ":now": now(),
        },
      })
    );

    // 3. Simulate work
    await sleep(3000);

    // 4. Decide outcome
    const isFailure = Math.random() < 0.15;

    const finalStatus = isFailure
      ? TransactionStatus.FAILED
      : TransactionStatus.COMPLETED;

    // 5. Final update
    await ddbDoc.send(
      new UpdateCommand({
        TableName: TABLE_NAME,
        Key: { id },
        UpdateExpression: "SET #s = :final, updatedAt = :now",
        ConditionExpression: "#s = :processing",
        ExpressionAttributeNames: { "#s": "status" },
        ExpressionAttributeValues: {
          ":final": finalStatus,
          ":processing": TransactionStatus.PROCESSING,
          ":now": now(),
        },
      })
    );

    console.log(`Transaction ${id} → ${finalStatus}`);
  } catch (err) {
    console.error("Processing error:", err);
  }
};