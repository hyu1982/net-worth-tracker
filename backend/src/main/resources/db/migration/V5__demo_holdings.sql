-- ============================================================
-- DEMO holdings data (simulated stocks) so the Holdings page
-- can be explored before real Robinhood/Fidelity imports.
-- Everything is labeled DEMO. To remove later:
--   delete from account where plaid_account_id like 'demo-%';
-- ============================================================

insert into account (item_id, plaid_account_id, name, official_name, account_type, subtype,
                     currency, current_balance, nickname, account_group, investment_category)
select i.id, 'demo-roth-ira', 'Demo Roth IRA', 'Demo Roth IRA (simulated data)',
       'investment', 'ira', 'USD', 0, 'DEMO Roth IRA', 'Investments', 'Roth IRA'
from (select id from plaid_item order by id limit 1) i
where not exists (select 1 from account where plaid_account_id = 'demo-roth-ira');

insert into account (item_id, plaid_account_id, name, official_name, account_type, subtype,
                     currency, current_balance, nickname, account_group, investment_category)
select i.id, 'demo-brokerage', 'Demo Brokerage', 'Demo Taxable Brokerage (simulated data)',
       'investment', 'brokerage', 'USD', 0, 'DEMO Brokerage', 'Investments', 'Brokerage (Taxable)'
from (select id from plaid_item order by id limit 1) i
where not exists (select 1 from account where plaid_account_id = 'demo-brokerage');

insert into security (security_id, symbol, name, security_type) values
    ('demo-aapl', 'AAPL', 'Apple Inc.', 'eq'),
    ('demo-msft', 'MSFT', 'Microsoft Corp.', 'eq'),
    ('demo-nvda', 'NVDA', 'NVIDIA Corp.', 'eq'),
    ('demo-voo',  'VOO',  'Vanguard S&P 500 ETF', 'etf'),
    ('demo-tsla', 'TSLA', 'Tesla Inc.', 'eq'),
    ('demo-amd',  'AMD',  'Advanced Micro Devices Inc.', 'eq')
on conflict (security_id) do nothing;

-- Random share counts per demo account
insert into holding (account_id, security_id, quantity, updated_at)
select a.id, s.id, round(((5 + random() * 120)::numeric), 2), now()
from account a
join security s on
     (a.plaid_account_id = 'demo-roth-ira'   and s.symbol in ('AAPL', 'VOO', 'NVDA'))
  or (a.plaid_account_id = 'demo-brokerage' and s.symbol in ('MSFT', 'TSLA', 'AMD', 'VOO'))
where a.plaid_account_id in ('demo-roth-ira', 'demo-brokerage')
  and not exists (select 1 from holding h where h.account_id = a.id and h.security_id = s.id);

-- ~2 weeks of random-walk daily prices ending on the most recent weekday
do $$
declare
    sec record;
    cur numeric;
    p   numeric;
    d   date;
begin
    for sec in select id, symbol from security where security_id like 'demo-%' loop
        cur := case sec.symbol
                   when 'AAPL' then 247.30
                   when 'MSFT' then 471.85
                   when 'NVDA' then 189.40
                   when 'VOO'  then 592.15
                   when 'TSLA' then 398.60
                   when 'AMD'  then 163.25
               end;
        p := cur;
        d := current_date - 2;
        for i in 0..11 loop
            if extract(dow from d) between 1 and 5 then
                insert into holding_price_history (security_id, price_date, price)
                values (sec.id, d, round(p, 2))
                on conflict (security_id, price_date) do nothing;
                p := p / (1 + (random() - 0.47) * 0.035);
            end if;
            d := d - 1;
        end loop;
    end loop;
end $$;

-- Latest price per share + plausible cost basis (82%-112% of current value)
with latest as (
    select distinct on (security_id) security_id, price, price_date
    from holding_price_history
    order by security_id, price_date desc
)
update holding h
set price       = l.price,
    price_as_of = l.price_date,
    cost_basis  = round((l.price * h.quantity * (0.82 + random() * 0.30))::numeric, 2)
from latest l
where h.security_id = l.security_id
  and h.account_id in (select id from account where plaid_account_id like 'demo-%');

-- Demo account balances = sum of holdings values (feeds net worth too)
update account a
set current_balance = (select coalesce(sum(h.quantity * h.price), 0)
                       from holding h where h.account_id = a.id)
where a.plaid_account_id like 'demo-%';