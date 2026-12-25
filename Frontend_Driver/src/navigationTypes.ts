export type TasksStackParams = {
  Tasks: {today?: number} | undefined;
  TaskDetail: { localKey: string };
  SyncCenter: undefined;
};

export type MainTabParamList = {
  TasksTab: undefined;
  HistoryTab: undefined;
  AlertsTab: undefined;
  KpiTab: undefined;
  ProfileTab: undefined;
};
