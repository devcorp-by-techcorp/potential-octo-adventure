/**
 * Client documents — the files the studio has shared on each enquiry
 * (`/api/client/enquiries/{id}/documents`). A document the studio has replaced keeps its earlier
 * shared versions, each marked with its number.
 */
import React, { useState } from "react";
import { View, Text, ScrollView } from "react-native";
import { useTokens } from "~/theme/useTokens";
import { useResponsive } from "~/hooks/useResponsive";
import { Eyebrow, Display, Body, Button } from "~/components/ui";
import { Alert, Loading } from "~/components/BookingDetail";
import { LoadFailed } from "~/components/LoadFailed";
import { Icon } from "~/components/Icon";
import { useSession } from "~/state/session";
import { useClientQuery } from "~/query/QueryProvider";
import { keys } from "~/query/keys";
import { calendarLabel, localDateTime } from "~/data/dates";
import { documentDownloadPath, documentKind, downloadFailedMessage, listMyDocuments, listMyEnquiries, portalLoadMessage } from "~/api/clientPortal";
import type { MyDocument, MyEnquiry } from "~/api/clientPortal";
import { SaveError, saveFile } from "~/api/saveFile";

export default function Documents() {
  const { space } = useTokens();
  const { gutter } = useResponsive();
  const { api } = useSession();
  const enquiries = useClientQuery(keys.myEnquiries(), () => listMyEnquiries(api));

  return (
    <ScrollView contentContainerStyle={{ padding: gutter, gap: space.s4 }}>
      <View>
        <Eyebrow>Documents</Eyebrow>
        <Display size={34} style={{ marginTop: 6 }}>Your files</Display>
        <Body muted size={12.5} style={{ marginTop: 4, maxWidth: 520 }}>Files the studio has shared with you.</Body>
      </View>
      {enquiries.isPending ? <Loading label="Loading your documents" /> : null}
      {enquiries.isError ? <LoadFailed text={portalLoadMessage(enquiries.error)} busy={enquiries.isFetching} onRetry={() => { enquiries.refetch(); }} /> : null}
      {enquiries.data && !enquiries.data.length ? <Body muted>The studio hasn’t shared any documents with you yet.</Body> : null}
      {enquiries.data?.map((e) => <EnquiryFiles key={e.id} enquiry={e} />)}
    </ScrollView>
  );
}

function EnquiryFiles({ enquiry }: { enquiry: MyEnquiry }) {
  const { theme, radius } = useTokens();
  const { fs } = useResponsive();
  const { api } = useSession();
  const files = useClientQuery(keys.myDocuments(enquiry.id), () => listMyDocuments(api, enquiry.id));
  return (
    <View style={{ gap: 10 }}>
      <Text accessibilityRole="header" style={{ fontFamily: "Inter_600SemiBold", fontSize: fs(14), color: theme.ink.primary }}>{`${enquiry.event_type} · ${calendarLabel(enquiry.preferred_date)}`}</Text>
      {files.isPending ? <Loading label="Loading documents" /> : null}
      {files.isError ? <LoadFailed text={portalLoadMessage(files.error)} busy={files.isFetching} onRetry={() => { files.refetch(); }} /> : null}
      {files.data && !files.data.length ? <Body muted size={12.5}>No documents shared yet.</Body> : null}
      {files.data?.length ? (
        <View style={{ borderWidth: 1, borderColor: theme.border.subtle, borderRadius: radius.sm, overflow: "hidden" }}>
          {files.data.map((d, i) => <FileRow key={d.id} enquiryId={enquiry.id} file={d} first={i === 0} />)}
        </View>
      ) : null}
    </View>
  );
}

function FileRow({ enquiryId, file, first }: { enquiryId: string; file: MyDocument; first: boolean }) {
  const { theme } = useTokens();
  const { fs } = useResponsive();
  const { api } = useSession();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const name = file.version > 1 ? `${file.title} (version ${file.version})` : file.title;

  const download = async () => {
    setBusy(true);
    setError("");
    try {
      await saveFile({ ...api.file(documentDownloadPath(enquiryId, file.id)), filename: file.filename, contentType: file.content_type });
    } catch (e) {
      setError(downloadFailedMessage(e instanceof SaveError ? e.status : 0));
    }
    setBusy(false);
  };

  return (
    <View style={{ gap: 10, padding: 14, backgroundColor: theme.surface.raised, borderTopWidth: first ? 0 : 1, borderColor: theme.border.subtle }}>
      <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 12 }}>
        <Icon name="doc" size={20} color={theme.brand.gold} />
        <View style={{ flexGrow: 1, flexBasis: 170, minWidth: 0 }}>
          <Text style={{ fontFamily: "Inter_600SemiBold", fontSize: fs(13), color: theme.ink.primary }}>{name}</Text>
          <Text style={{ fontFamily: "JetBrainsMono_400Regular", fontSize: 10.5, color: theme.ink.tertiary, marginTop: 3 }}>{`${documentKind(file)} · ${localDateTime(file.created_at)}`}</Text>
        </View>
        <Button label="Download" icon="download" variant="ghost" busy={busy} accessibilityLabel={`Download ${name}`} onPress={() => { void download(); }} />
      </View>
      {error ? <Alert text={error} /> : null}
    </View>
  );
}
