# @shiftlabs/codemode-postgres

Query PostgreSQL from codemode, through the [network](../../docs/sdk.md#send-traffic-through-a-network) the connection names.

```bash
codemode install npm:@shiftlabs/codemode-postgres
codemode connection add db --plugin postgres \
  --set host=orders-db --set database=orders --set user=agent --set password=$POSTGRES_PASSWORD
codemode exec 'return await postgres.query({ sql: "SELECT * FROM orders WHERE total > $1", params: [50] })'
```

It needs a codemode newer than 0.48.0.

Every call opens its own connection with the call's network (`networkOf(ctx).dial`), so a connection whose host routes it through a tailnet reaches the database only there. The connection closes when the call ends, or when the run that made it stops.

| Action | Access | Does |
|---|---|---|
| `tables` | read | Lists the tables and views the user can see, with their schema |
| `query` | read | Runs one statement in a read-only transaction and answers its columns and rows. The database refuses a write, and a second statement is refused before anything runs |
| `execute` | write | Runs one statement that may change data, and answers its rows and row count. Several statements in one call are refused |

An answer holds at most 1,000 rows. Rows are read through a cursor that stops one row past that, so a statement returning millions of rows costs no more memory than one returning a thousand; a cut answer says so and gives no row count. A change made by `execute` still happens in full. A statement may run 60 seconds.

| Field | Variable | |
|---|---|---|
| `host` | `POSTGRES_HOST` | The server's name or address |
| `port` | `POSTGRES_PORT` | Default: 5432. Anything but a whole number from 1 to 65535 is refused before connecting |
| `database` | `POSTGRES_DATABASE` | |
| `user` | `POSTGRES_USER` | |
| `password` | `POSTGRES_PASSWORD` | |
| `ssl` | `POSTGRES_SSL` | `true` requires TLS, with the server's certificate checked; any value other than `true` or `false` is refused. A tailnet already encrypts the connection |

The tests run against a real server when `PG_TEST_PORT` names one, with a database `orders` holding a table `orders`.
