-- 清空所有資料表的內容
DELETE FROM Users;
DELETE FROM Rooms;
DELETE FROM Focus_Logs;

-- 將自動遞增的 ID (流水號) 歸零
DELETE FROM sqlite_sequence WHERE name='Users';
DELETE FROM sqlite_sequence WHERE name='Rooms';
DELETE FROM sqlite_sequence WHERE name='Focus_Logs';