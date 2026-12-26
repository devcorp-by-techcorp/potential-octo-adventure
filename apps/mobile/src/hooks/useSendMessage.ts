import { useRef } from "react";
import { ApiError } from "~/api/client";
import { sendMessage } from "~/api/clientPortal";
import { newRequestId } from "~/api/publicEnquiry";
import { useStudioMutation } from "~/query/QueryProvider";
import { useSession } from "~/state/session";

/**
 * Sends a client's message on an enquiry. The same words sent again after a failure carry the same
 * id, so the studio gets them once even if the first answer was lost.
 */
export function useSendMessage() {
  const { api } = useSession();
  const attempts = useRef<Record<string, { id: string; text: string }>>({});
  return useStudioMutation(
    async ({ enquiryId, text }: { enquiryId: string; text: string }) => {
      const last = attempts.current[enquiryId];
      const message = last?.text === text ? last : { id: newRequestId(), text };
      attempts.current[enquiryId] = message;
      try {
        const sent = await sendMessage(api, enquiryId, message);
        delete attempts.current[enquiryId];
        return sent;
      } catch (e) {
        if (e instanceof ApiError && e.kind === "conflict") delete attempts.current[enquiryId];
        throw e;
      }
    },
    ({ enquiryId }) => ({ kind: "myMessage", enquiryId }),
    { refreshOnError: ({ enquiryId }) => ({ kind: "myMessage", enquiryId }) }
  );
}
