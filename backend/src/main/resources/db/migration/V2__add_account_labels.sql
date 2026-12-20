-- User-defined account labels: custom display name + category/group
alter table account add column nickname varchar(255);
alter table account add column account_group varchar(64);