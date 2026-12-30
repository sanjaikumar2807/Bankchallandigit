-- Run once in Workbench as a local MySQL administrator (MySQL 8.0.18+).
-- Stop on any error. Save the generated password privately.
CREATE DATABASE IF NOT EXISTS bank_challan_mirror CHARACTER SET utf8mb4 COLLATE utf8mb4_bin;
ALTER DATABASE bank_challan_mirror CHARACTER SET utf8mb4 COLLATE utf8mb4_bin;
CREATE USER 'challan_mirror_app'@'localhost' IDENTIFIED BY RANDOM PASSWORD;
GRANT SELECT, INSERT, UPDATE, CREATE, ALTER, INDEX, REFERENCES ON `bank\_challan\_mirror`.* TO 'challan_mirror_app'@'localhost';
