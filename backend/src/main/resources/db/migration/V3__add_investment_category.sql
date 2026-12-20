-- Investment sub-category (e.g. "Roth IRA", "Traditional 401K")
alter table account add column investment_category varchar(64);