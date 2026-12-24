"use client";

import {useEffect, useMemo, useRef} from "react";

import {
  useCustomerEventList,
  type CustomerEventListItem,
} from "./customer-event-list";
import {toWebItem} from "./customer-event-list-cloud-contract";
import {CUSTOMER_EVENT_LIST_CLOUD_ENABLED} from "./customer-event-list-cloud-transport";
import {useCustomerEventListCloudAsync} from "./use-customer-event-list-cloud-async";

export function useSharedEventListItems(): {
  items: readonly CustomerEventListItem[];
  readCurrentItems: () => readonly CustomerEventListItem[];
} {
  const {items: localItems, readItems} = useCustomerEventList();
  const cloud = useCustomerEventListCloudAsync();
  const cloudItems = useMemo(
    () =>
      cloud.state.document?.entries.flatMap((entry) => {
        const projection = toWebItem(entry);
        return projection.status === "supported" ? [projection.item] : [];
      }) ?? [],
    [cloud.state.document],
  );
  const cloudItemsRef = useRef<readonly CustomerEventListItem[]>(cloudItems);
  useEffect(() => {
    cloudItemsRef.current = cloudItems;
  }, [cloudItems]);

  const items = CUSTOMER_EVENT_LIST_CLOUD_ENABLED ? cloudItems : localItems;

  return {
    items,
    readCurrentItems: () =>
      CUSTOMER_EVENT_LIST_CLOUD_ENABLED ? cloudItemsRef.current : readItems(),
  };
}
